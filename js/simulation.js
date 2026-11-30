/** One country clock. Quarterly entry points remain compatibility adapters. */
window.Simulation = {
    electionDate(year) {
        const first=new Date(Date.UTC(year,10,1));
        return new Date(Date.UTC(year,10,2+(8-first.getUTCDay())%7));
    },
    campaignDate(gs=window.GameEngine.state) {
        const end=this.electionDate(gs.isIncumbentRun?2032:2028);
        end.setUTCDate(end.getUTCDate()-(gs.totalWeeks-Math.min(gs.week,gs.totalWeeks))*7);
        return end;
    },
    ensure(p) {
        window.PresidencySystem._ensureLivingState(p);
        p.month=p.month || Math.max(1,Math.min(49,p.calendar.monthsElapsed+1));
        p.encounters=p.encounters || [];
        p.calendar.completed=p.calendar.completed || [];
        p.fiscal.nominalGDP=p.fiscal.nominalGDP || 100;
        p.fiscal.debtStock=p.fiscal.debtStock ?? p.fiscal.debt*p.fiscal.nominalGDP/100;
        p.fiscal.balancedMonths=p.fiscal.balancedMonths || 0;
        p.fiscal.policyAnnual=p.fiscal.policyAnnual || 0;
        if (!p.fiscal.budget || Math.abs(p.fiscal.deficit + p.fiscal.budget.balance) > .001) this.refreshBudget(p);
        return p;
    },
    label(p=window.GameEngine.state.presidency) {
        const month=p.month || Math.max(1,(p.calendar?.monthsElapsed||0)+1);
        const date=new Date(Date.UTC(2029+(p.term-1)*4,month-1,20));
        return date.toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
    },
    deadlines(p) {
        const list = [];
        const add = (months, label) => {
            for (const month of months) {
                if (month >= p.month && !p.calendar.completed.includes(`${p.term}:${month}`)) {
                    list.push({month, label});
                }
            }
        };
        add([4, 16, 28, 40], 'Budget deadline');
        add([12, 24, 36], 'State of the Union');
        add([13, 31], 'Court vacancy');
        add([23], 'Midterm results');
        if (p.term === 1 && !window.GameEngine.state.isIncumbentRun) add([41], 'Re-election campaign');
        add([48], 'Final month in this term');
        return list.sort((a, b) => a.month - b.month);
    },
    receipt(p, title, detail) {
        p.receipts ||= [];
        p.receipts.push({month:p.month, date:this.label(p), title, detail});
        if (p.receipts.length > 12) p.receipts.shift();
    },
    canStartSecondTerm(gs=window.GameEngine.state) {
        const p = gs.presidency;
        return !!(gs.isIncumbentRun && gs.electionResult?.winner === 'player' &&
            p?.term === 1 && p.over && p.month >= 49 && !p.removedFromOffice && p.population > 0 &&
            (!p.ending || p.ending.reason === 'completed'));
    },
    retainedCabinet(snapshot) {
        const posts = {};
        for (const [postId, member] of Object.entries(snapshot?.administration?.members || {})) {
            const appointee = snapshot.transition?.posts?.[postId];
            if (member.status === 'ACTIVE' && appointee?.name === member.name && !appointee.acting) {
                posts[postId] = {...appointee};
            }
        }
        return posts;
    },
    finishTerm(reason) {
        const gs = window.GameEngine.state;
        const p = gs.presidency;
        if (!p || p.ending) return p?.ending ?? null;
        p.ending = {reason, term:p.term, month:p.month};
        p.over = true;
        p.pendingEvent = null;
        p.encounters = [];
        gs.concurrentCampaign = false;
        gs.countryMonthDue = false;
        if (gs.narrative?.pending?.phase === 'presidency') gs.narrative.pending = null;
        window.CareerSystem.record('term_ended', p.ending);
        window.CareerSystem.closeTerm(p);
        p.legacy = window.PresidencySystem.computeLegacy();
        window.SaveStore?.save();
        return p.ending;
    },
    endMonth() {
        const gs=window.GameEngine.state, p=gs.presidency, PS=window.PresidencySystem;
        if (!p || p.over) return null;
        this.ensure(p);
        if (p.pendingEvent) return p.pendingEvent;
        if (p.term===1 && p.month>=41 && !gs.concurrentCampaign && !gs.isIncumbentRun && !gs.legacyElectionInterlude) {
            return p.pendingEvent={kind:'reelection'};
        }
        if (gs.concurrentCampaign && !gs.electionResult && !gs.countryMonthDue) return {kind:'campaign_due'};
        if (!p.acted) window.CareerSystem.record('maintain_course',{month:p.month});
        p.acted=true;
        const key=`${p.term}:${p.month}`;
        if (!p.calendar.completed.includes(key)) {
            p.calendar.completed.push(key);
            if ([4,16,28,40].includes(p.month)) p.encounters.push({kind:'budget'});
            if ([12,24,36].includes(p.month)) p.encounters.push({kind:'sotu'});
            if ([13,31].includes(p.month)) p.encounters.push({kind:'scotus'});
            if (!p.impeached && !p.congress.houseMajority && PS._impeachmentTriggered()) p.encounters.push({kind:'impeachment'});
            if (PS.atWar()) {
                const posture=p.pendingPosture || 'hold'; p.pendingPosture=null;
                const result=posture==='negotiate'?window.WarSystem.negotiate():window.WarSystem.fightRound(posture);
                if (p.over) return {kind:'warbattle',result};
                p.encounters.push({kind:'warbattle',result});
            } else {
                const unseen=PS.CRISES.filter(c=>!p.crisisLog.some(x=>x.id===c.id) &&
                    (c.id !== 'leaks' || PS.cabinetEffects().leakRisk));
                const scandals=PS.PRES_SCANDALS.filter(s=>!p.scandals.some(x=>x.id===s.id));
                const roll=window.GameEngine.random();
                if (roll<.14 && unseen.length) p.encounters.push({kind:'crisis',id:unseen[Math.floor(window.GameEngine.random()*unseen.length)].id});
                else if (roll < .14 + PS._scandalRisk() / 3 && scandals.length) {
                    p.encounters.push({kind:'scandal',id:scandals[Math.floor(window.GameEngine.random()*scandals.length)].id});
                }
            }
        }
        return this.completeMonth() || {kind:'advanced'};
    },
    calculateBudget(p, adjustments={}) {
        const {fiscal, economy} = p;
        const revenueAdjustment = adjustments.revenueAdjustment ?? fiscal.revenueAdjustment ?? 0;
        const spendingAdjustment = adjustments.spendingAdjustment ?? fiscal.spendingAdjustment ?? 0;
        const shutdown = adjustments.shutdown ?? fiscal.shutdown;
        const debt = adjustments.debt ?? fiscal.debt;
        const budget = {
            revenue:18.5 + Math.max(-2, economy.gdp - 2) * .3 + revenueAdjustment,
            mandatory:14.5,
            domestic:Math.max(0, 5.5 + (fiscal.policyAnnual || 0) + spendingAdjustment),
            defense:3.4 + (p.war && !p.war.resolved ? 1.2 : 0),
            debtService:debt * .026,
            emergency:(shutdown ? .4 : 0) + (p.collapse.active ? 1.5 : 0),
        };
        budget.balance = budget.revenue - budget.mandatory - budget.domestic - budget.defense - budget.debtService - budget.emergency;
        return budget;
    },
    refreshBudget(p) {
        p.fiscal.budget = this.calculateBudget(p);
        p.fiscal.deficit = -p.fiscal.budget.balance;
    },
    fiscalMonth(p) {
        const f=p.fiscal, e=p.economy, previous=f.debt;
        // Every flow is an annual percentage of the current GDP, divided by 12.
        const b=this.calculateBudget(p);
        f.budget=b; f.deficit=-b.balance;
        const borrowing=Math.max(-f.debtStock,f.deficit*f.nominalGDP/1200);
        f.debtStock += borrowing;
        const oldGDP=f.nominalGDP;
        f.nominalGDP*=Math.pow(1+Math.max(-20,e.gdp+e.inflation)/100,1/12);
        f.debt=f.debtStock/f.nominalGDP*100;
        f.balancedMonths=f.deficit<=0?f.balancedMonths+1:0;
        window.CareerSystem.fiscalEntry('Monthly budget and GDP',f.debt-previous,
            `Annualized deficit ${f.deficit.toFixed(2)}% GDP; borrowing ${borrowing.toFixed(3)} units; GDP ${oldGDP.toFixed(3)} → ${f.nominalGDP.toFixed(3)}.`,
            {borrowing,gdp:f.nominalGDP,debtStock:f.debtStock,budget:{...b}});
    },
    completeMonth() {
        const gs=window.GameEngine.state, p=gs.presidency, PS=window.PresidencySystem;
        if (!p || p.over || p.pendingEvent) return p?.pendingEvent;
        this.ensure(p);
        if (p.encounters.length) return p.pendingEvent=p.encounters.shift();
        const key = `${p.term}:${p.month}`;
        if (p.calendar.completed.includes(key) && p.calendar.narrativeMonth !== key) {
            p.calendar.narrativeMonth = key;
            const entry = window.NarrativeDirector?.next(gs, 'presidency');
            if (entry) return p.pendingEvent = {kind:'narrative', entry};
        }
        p.pendingEvent=null;
        const previous = {approval:p.approval, debt:p.fiscal.debt, gdp:p.economy.gdp, stability:p.stability.score};
        PS._runMonthlyPulses(p,1);
        if(p.signature?.funded && !p.fiscal.shutdown) p.signature.fundedMonths=(p.signature.fundedMonths||0)+1;
        const e=p.economy;
        e.gdp=Math.max(-15,e.gdp+(window.GameEngine.random()-.48)*.2+PS.cabinetEffects().econBias/3);
        e.unemployment=Math.max(2.5,e.unemployment+(window.GameEngine.random()-.5)*.14-(e.gdp>2.5?.033:-.033));
        e.inflation=Math.max(.5,e.inflation+(window.GameEngine.random()-.5)*.17);
        for (const eo of p.eos) if (!eo.struck && window.GameEngine.random()<1-Math.pow(.92,1/3)) {eo.struck=true;p.legacyPoints-=3;p.log.push(`Court invalidates ${eo.name}.`);}
        for (const s of p.scandals) {s.heat=Math.max(0,Math.min(100,s.heat+(s.coverup?8/3:-14/3)));}
        this.fiscalMonth(p);
        const target=47+e.gdp*3-Math.max(0,e.inflation-2.5)*3-Math.max(0,e.unemployment-4)*2;
        p.approval=Math.max(15,Math.min(80,p.approval+(target-p.approval)*(1-Math.pow(.75,1/3))-(p.fiscal.shutdown?1:0)));
        if (p.approval>=52 && p.month%3===0) p.capital=Math.min(12,p.capital+1);
        if (p.signature?.id==='balance' && !p.signature.done && p.fiscal.balancedMonths>=12) {
            p.signature.progress=p.signature.target; PS._addInitiative(0,'twelve consecutive balanced months');
        }
        if(p.signature && !p.signature.done && p.signature.progress>=p.signature.target && PS.signatureOutcomeReady(p)) PS._addInitiative(0,'verified delivery');
        p.peaceMonths = PS.atWar() ? 0 : (p.peaceMonths || 0) + 1;
        window.CareerSystem.updatePromises(p);
        if (p.month===23 && !p.midtermsDone) {
            p.midtermsDone=true;
            const shift=p.approval>=52?1:p.approval>=45?-2:-4;
            p.congress.senateSeats=Math.max(40,Math.min(60,p.congress.senateSeats+shift));
            p.congress.houseSeats=Math.max(170,Math.min(265,p.congress.houseSeats+shift*5));
            p.congress.houseMajority=p.congress.houseSeats>=218;
            p.log.push(`Midterms: ${shift>=0?'+':''}${shift} Senate seats; House ${p.congress.houseSeats}/435.`);
            window.CareerSystem.record('midterms',{senate:p.congress.senateSeats,house:p.congress.houseSeats});
            this.receipt(p, 'Midterm election results', `Your party now holds ${p.congress.senateSeats}/100 Senate seats and ${p.congress.houseSeats}/435 House seats.`);
        }
        if (p.term===2 && p.month===25) p.timeline.push({month:p.month,kind:'succession',text:'The vice president and cabinet contenders begin competing for the next nomination.'});
        if (p.term===2 && p.month===37) {p.timeline.push({month:p.month,kind:'legacy',text:'Your final year begins. Congress weighs your remaining agenda against the succession campaign.'});p.capital=Math.max(0,p.capital-1);}
        if (p.month%12===0) gs.career.annualSnapshots.push({term:p.term,year:2028+(p.term-1)*4+p.month/12,approval:p.approval,debt:p.fiscal.debt,deficit:p.fiscal.deficit,population:p.population,economy:{...e},stability:p.stability.tier,laws:p.enacted.length,wars:p.warLog.length});
        p.monthlyChange = {
            date:this.label(p),
            approval:p.approval - previous.approval,
            debt:p.fiscal.debt - previous.debt,
            gdp:p.economy.gdp - previous.gdp,
            stability:p.stability.score - previous.stability,
        };
        if (gs.concurrentCampaign && !gs.electionResult) this.updateIncumbentPolling(gs, p);
        p.month++; p.quarter=Math.floor((p.month-1)/3)+1; p.acted=false;
        gs.countryMonthDue=false;
        if (gs.concurrentCampaign) {
            window.CareerSystem.snapshotCountry(p);
            gs.accountability.docket=window.CareerSystem.buildDocket({...gs.incumbentSeed,...PS.computeLegacy(),debt:p.fiscal.debt,deficit:p.fiscal.deficit,gdp:p.economy.gdp,inflation:p.economy.inflation},gs.career);
        }
        if (p.month>48) this.finishTerm('completed');
        window.SaveStore?.save();
    },
    incumbentMood(p) {
        return p.approval * .08 + p.economy.gdp * .14 - p.economy.inflation * .12 -
            (p.fiscal.shutdown ? .4 : 0) - (p.collapse.active ? 1.1 : 0) - (p.war && !p.war.resolved ? .15 : 0);
    },
    updateIncumbentPolling(gs, p) {
        const mood = this.incumbentMood(p);
        const previous = gs.accountability.countryMood ?? mood;
        const shift = Math.max(-.75, Math.min(.75, mood - previous));
        gs.accountability.countryMood = mood;
        if (Math.abs(shift) < .03) return;
        for (const poll of Object.values(gs.statePolling)) {
            poll.player += shift;
            poll.opponent -= shift;
        }
        gs.accountability.countryShift = Math.round(shift * 100) / 100;
        this.receipt(p, 'The governing record moves the race', `National conditions changed the incumbent’s standing by ${shift >= 0 ? '+' : ''}${shift.toFixed(2)} points before polling uncertainty.`);
        window.CampaignDepth?.generatePolls(gs);
    },
    advanceTo(months) {
        const p=window.GameEngine.state.presidency;
        if (![1,3,6,12].includes(months) || !p) return {ok:false};
        const start=p.month || 1; let event;
        for(let i=0;i<months && !p.over;i++) { event=this.endMonth(); if (event?.kind!=='advanced') break; }
        return {ok:true,advanced:(p.month||1)-start,event};
    },
};
