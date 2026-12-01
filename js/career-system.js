/**
 * Election 2028 — career continuity and accountability.
 * Keeps one political history across campaigns and presidential terms.
 */
window.CareerSystem = {
    create() {
        return {
            version: 1,
            started: 2028,
            usedQuestionIds: [],
            usedEventIds: [],
            usedHeadlineKeys: [],
            decisions: [],
            promises: [],
            fiscal: [],
            wars: [],
            crises: [],
            scandals: [],
            elections: [],
            annualSnapshots: [],
            termSummaries: [],
            completedSignatures: [],
            failedSignatures: [],
            closedTerms: [],
            docket: null,
            countrySnapshot: null,
        };
    },

    ensure(gs) {
        if (!gs.career) gs.career = this.create();
        const fresh = this.create();
        for (const [key, value] of Object.entries(fresh)) {
            if (gs.career[key] === undefined) gs.career[key] = Array.isArray(value) ? [] : value;
        }
        return gs.career;
    },

    clone(value) {
        return value == null ? value : JSON.parse(JSON.stringify(value));
    },

    record(type, data) {
        const gs = window.GameEngine.state;
        const career = this.ensure(gs);
        const entry = {
            id: `${type}_${career.decisions.length + 1}`,
            type,
            term: gs.presidency ? gs.presidency.term : (gs.incumbentSeed ? 1 : 0),
            quarter: gs.presidency ? gs.presidency.quarter : null,
            month: gs.presidency?.month || null,
            week: gs.week || null,
            ...this.clone(data),
        };
        career.decisions.push(entry);
        return entry;
    },

    fiscalEntry(source, delta, detail, metrics={}) {
        const gs = window.GameEngine.state;
        const p = gs.presidency;
        if (p.fiscal.nominalGDP && source !== 'Monthly budget and GDP') {
            p.fiscal.debtStock=p.fiscal.debt*p.fiscal.nominalGDP/100;
        }
        const career = this.ensure(gs);
        const entry = {
            term:p.term, quarter:p.quarter, source, delta:Math.round(delta * 10) / 10,
            debtAfter:Math.round(p.fiscal.debt * 10) / 10, detail:detail || source,
            month:p.month, ...this.clone(metrics),
        };
        p.fiscal.ledger = p.fiscal.ledger || [];
        p.fiscal.ledger.push(entry);
        career.fiscal.push(this.clone(entry));
        return entry;
    },

    snapshotCountry(p) {
        const gs = window.GameEngine.state;
        const career = this.ensure(gs);
        const snapshot = {
            term:p.term,
            month:p.month,
            peaceMonths:p.peaceMonths,
            economy:this.clone(p.economy),
            fiscal:this.clone(p.fiscal),
            congress:this.clone(p.congress),
            enacted:this.clone(p.enacted),
            failedBills:this.clone(p.failedBills || []),
            eos:this.clone(p.eos),
            scotus:this.clone(p.scotus),
            policies:this.clone(p.policies),
            crisisLog:this.clone(p.crisisLog),
            warLog:this.clone(p.warLog),
            war:this.clone(p.war),
            scandals:this.clone(p.scandals),
            world:this.clone(p.world),
            administration:this.clone(p.administration),
            transition:this.clone(gs.transition),
            coalitions:this.clone(p.coalitions),
            institutions:this.clone(p.institutions),
            stability:this.clone(p.stability),
            population:p.population,
            collapse:this.clone(p.collapse),
            diplomaticStanding:p.diplomaticStanding,
            signature:this.clone(p.signature),
            calendar:this.clone(p.calendar),
            timeline:this.clone(p.timeline),
            legacyPoints:p.legacyPoints,
        };
        career.countrySnapshot = snapshot;
        return snapshot;
    },

    restoreCountry(p, snapshot) {
        if (!snapshot) return p;
        const gs = window.GameEngine.state;
        for (const key of ['economy','fiscal','enacted','failedBills','eos','scotus','policies',
                           'crisisLog','warLog','war','scandals','world','coalitions','institutions',
                           'stability','collapse','timeline']) {
            if (snapshot[key] !== undefined) p[key] = this.clone(snapshot[key]);
        }
        for (const key of ['population','diplomaticStanding','legacyPoints']) {
            if (snapshot[key] !== undefined) p[key] = snapshot[key];
        }
        // New election results and newly confirmed ministers take precedence.
        for (const [id, member] of Object.entries(p.administration.members)) {
            const previous = snapshot.administration?.members?.[id];
            if (previous?.name === member.name && previous.status === 'ACTIVE') {
                member.relationship = previous.relationship;
                member.influence = previous.influence;
            }
        }
        p.fiscal.ledger = p.fiscal.ledger || [];
        p.log.push(`Term two inherits the country as governed: debt ${p.fiscal.debt}% of GDP, ${p.enacted.length} laws, ${p.scotus.length} justices, and ${p.warLog.length} completed wars.`);
        return p;
    },

    closeTerm(p) {
        const gs = window.GameEngine.state;
        const career = this.ensure(gs);
        if (career.closedTerms.includes(p.term)) return this.snapshotCountry(p);
        if (p.signature) {
            const bucket = p.signature.done ? career.completedSignatures : career.failedSignatures;
            if (!bucket.includes(p.signature.id)) bucket.push(p.signature.id);
            const promise = career.promises.find(x => x.id === p.signature.id && x.term === p.term);
            if (promise && !p.signature.done) this.settlePledge(promise, p, 'UNFINISHED');
        }
        for (const promise of career.promises) {
            if (promise.term === p.term && promise.status === 'ACTIVE') {
                this.settlePledge(promise, p, 'UNFINISHED');
            }
            if (p.term === 1 && promise.term === 2 && promise.status === 'ACTIVE' &&
                (gs.electionResult?.winner === 'opponent' || p.removedFromOffice || p.population <= 0 ||
                    ['removed', 'extinct'].includes(p.ending?.reason))) {
                this.settlePledge(promise, p, 'NOT_APPLICABLE');
            }
        }
        career.termSummaries.push({
            term:p.term, approval:p.approval, economy:this.clone(p.economy),
            debt:p.fiscal.debt, deficit:p.fiscal.deficit, population:p.population,
            stability:p.stability.tier, laws:p.enacted.length, wars:p.warLog.length,
            ending:p.ending?.reason || 'completed', month:p.month,
        });
        career.closedTerms.push(p.term);
        return this.snapshotCountry(p);
    },

    makePledge(gs, pledge, question) {
        const career = this.ensure(gs);
        if (career.promises.some(promise => promise.id === pledge.id)) return null;
        const promise = {
            ...this.clone(pledge), term: gs.isIncumbentRun ? 2 : 1,
            status: 'ACTIVE', madeWeek: gs.week, source: question.id
        };
        career.promises.push(promise);
        this.record('pledge_made', this.pledgeRecord(promise));
        return promise;
    },

    pledgeRecord(promise) {
        const campaign = promise.status === 'ACTIVE' && !!promise.source;
        return { promiseId: promise.id, title: promise.name, status: promise.status, policyId: promise.policyId,
            promisedTerm: promise.term, dueMonth: promise.dueMonth, source: promise.source,
            phase: campaign ? 'campaign' : 'presidency', campaignYear: campaign ? (promise.term === 2 ? 2032 : 2028) : undefined,
            progress: promise.progressAtResolution, result: promise.result };
    },

    promiseProgress(promise, country) {
        if (promise.progressAtResolution) return this.clone(promise.progressAtResolution);
        if (!country || country.term !== promise.term) return { current:null, target:null, label:null, met:false };
        if (promise.status !== 'ACTIVE' && promise.metric) return { current:null, target:null, label:null, met:promise.status === 'DELIVERED' };
        if (promise.metric === 'balance' || (!promise.metric && country.signature?.id === 'balance' && promise.id === 'balance')) {
            const current = country.fiscal?.balancedMonths || 0;
            return { current, target:12, label:'consecutive balanced months', met:current >= 12 };
        }
        if (promise.metric === 'peace') {
            const current = country.peaceMonths || 0;
            return { current, target:3, label:'consecutive months without active combat', met:current >= 3 };
        }
        if (promise.metric === 'policy_delivery') {
            const policy = country.policies?.find(item => item.id === promise.policyId);
            if (!policy) return { current:null, target:null, label:null, met:false, detail:'This program is absent from the current policy ledger.' };
            return { current:policy.implementation, target:policy.target, label:'implementation points',
                met:policy.effectsApplied === true, detail:policy.name, result:policy.name };
        }
        if (promise.metric === 'delivery') {
            const policy = country.policies?.find(item => item.effectsApplied && (item.term || 1) === promise.term &&
                (!promise.policyId || item.id === promise.policyId));
            return { current:policy ? 1 : 0, target:1, label:'law delivered this term', met:!!policy, result:policy?.name };
        }
        const signature = country.signature;
        if (signature?.id === promise.id) {
            return { current:signature.progress, target:signature.target, label:'initiative points', met:signature.done === true };
        }
        return { current:null, target:null, label:null, met:false };
    },

    settlePledge(promise, country, status, progress = this.promiseProgress(promise, country)) {
        if (promise.status !== 'ACTIVE') return;
        promise.status = status;
        promise.resolvedMonth = country.month;
        if (progress.current != null) promise.progressAtResolution = progress;
        if (status === 'DELIVERED' && progress.result) promise.result = progress.result;
        this.record('pledge_outcome', this.pledgeRecord(promise));
    },

    updatePromises(p) {
        const career = this.ensure(window.GameEngine.state);
        for (const promise of career.promises.filter(item => item.term === p.term && item.metric && item.status === 'ACTIVE')) {
            const progress = this.promiseProgress(promise, p);
            if (progress.met) this.settlePledge(promise, p, 'DELIVERED', progress);
            else if (p.month >= promise.dueMonth) this.settlePledge(promise, p, 'BROKEN', progress);
        }
    },

    evidence(category, date, rows, details = {}) {
        return { category, term: date?.term || null, month: date?.month || null,
            rows: rows.map(([key,label,value]) => ({ key, label, value })).filter(row => row.value != null), ...details };
    },

    policyRecords(country) {
        if (!country?.policies?.length) return [];
        return country.policies.filter(policy => (policy.term || 1) === 1).map(policy => {
            const summary = country.institutions && country.fiscal
                ? window.PresidencySystem.policySummary?.(country, policy) || policy : policy;
            const delivered = policy.effectsApplied === true;
            const suspended = summary.status === 'SUSPENDED';
            const status = delivered ? 'Delivered' : suspended ? 'Suspended' : 'Rolling out';
            const funding = Number.isFinite(summary.annualFunding) ? `${summary.annualFunding.toFixed(2)}% of GDP per year` : null;
            const progress = Number.isFinite(summary.implementation) && Number.isFinite(summary.target)
                ? `${summary.implementation}/${summary.target}` : null;
            const coverage = Number.isFinite(summary.coverage) ? `${Math.round(summary.coverage)}%` : null;
            const evidence = this.evidence('policy', country, [
                ['status', 'Delivery status', status], ['implementation', 'Implementation points', progress],
                ['annualFunding', 'Recurring budget impact', funding],
                ['coverage', delivered ? 'Beneficiaries reached' : 'Coverage measured to date', coverage]
            ], { policyId:policy.id, policyName:policy.name });
            const fact = evidence.rows.map(row => `${row.label}: ${row.value}`).join(' · ');
            const question = delivered
                ? `${policy.name} reached its delivery milestone. What result justifies keeping it in the next budget?`
                : suspended
                    ? `You suspended ${policy.name}. Should the next administration restart it or return the funding to the budget?`
                    : `${policy.name} passed but is still rolling out. What should take priority if its funding or delivery capacity falls short?`;
            return { id:`record_policy_${policy.id}`, title:policy.name, issue:'Policy Delivery', severity:suspended ? 67 : delivered ? 28 : 54,
                question, fact, evidence, policyStatus:status, deadline:18,
                attack:delivered ? null : `Voters are asking what happened to ${policy.name}.` };
        }).sort((left,right) => right.severity-left.severity);
    },

    buildDocket(seed, career) {
        career = career || this.ensure(window.GameEngine.state);
        const liabilities = [];
        const achievements = [];
        const serving = window.GameEngine.state?.presidency;
        const country = serving?.term === 1 ? serving : career.countrySnapshot;
        const policies = country?.term === 1 ? this.policyRecords(country) : [];
        liabilities.push(...policies.filter(item => item.attack).slice(0, 2));
        for(const promise of career.promises.filter(p=>p.metric && p.term===1 && p.status!=='DELIVERED')) {
            const pending = promise.status === 'ACTIVE';
            liabilities.push({id:`record_${promise.id}`,issue:'Presidential Power',severity:pending ? 45 : 66,title:`Pledge: ${promise.name}`,
                question:pending ? `Your pledge to ${promise.name} is still due this term. What remains to be funded and delivered?`
                    : `During the campaign you promised ${promise.name}. What happened to the deadline, the funding, and the result?`,
                attack:'The campaign pledge remains part of the public record.',fact:`Pledge status: ${promise.status}; deadline: term ${promise.term}, month ${promise.dueMonth}; made in campaign week ${promise.madeWeek}.`});
        }
        const debtStart = 100;
        const debtRise = Math.round(((seed.debt || debtStart) - debtStart) * 10) / 10;
        if (debtRise > 2) liabilities.push({
            id:'record_debt', issue:'Debt & Taxes', severity:Math.min(100, 45 + debtRise),
            title:`Debt rose ${debtRise.toFixed(1)} points`,
            question:`The national debt rose from ${debtStart}% to ${Number(seed.debt).toFixed(1)}% of GDP during your first term. Which of your decisions caused that increase, and why should voters trust your second-term plan?`,
            attack:`The president promised discipline and added ${debtRise.toFixed(1)} points to the debt.`,
            fact:`Debt at this campaign checkpoint: ${Number(seed.debt).toFixed(1)}% of GDP.`,
        });
        if(seed.deficit>0) liabilities.push({id:'record_deficit',issue:'Debt & Taxes',severity:60,
            title:`Annual deficit: ${Number(seed.deficit).toFixed(1)}% of GDP`,
            question:`Your government is borrowing at an annual rate of ${Number(seed.deficit).toFixed(1)}% of GDP. Defend what that borrowing funds and identify the taxes or spending you would change next term.`,
            attack:'The incumbent must account for recurring borrowing, not only the headline debt ratio.',
            fact:`Annualized deficit: ${Number(seed.deficit).toFixed(1)}% of GDP; debt stock ratio: ${Number(seed.debt||100).toFixed(1)}%.`});
        const budget = career.fiscal.filter(entry => entry.term === 1 && entry.choice && entry.budget).at(-1);
        for (const item of liabilities.filter(entry => ['record_debt','record_deficit'].includes(entry.id))) {
            item.evidence = this.evidence('fiscal',country,[
                ['debt','Debt ratio',Number.isFinite(seed.debt) ? `${seed.debt.toFixed(1)}% of GDP` : null],
                ['deficit','Annualized balance',Number.isFinite(seed.deficit) ? `${(-seed.deficit).toFixed(1)}% of GDP` : null],
                ['budget','Most recent budget decision',budget?.detail],
                ['budgetMonth','Date of that decision',budget?.month ? `Term 1, month ${budget.month}` : null]
            ]);
        }
        if (seed.warsLost) liabilities.push({
            id:'record_war_loss', issue:'Foreign Policy', severity:90,
            title:`Lost ${seed.warsLost} war${seed.warsLost === 1 ? '' : 's'}`,
            question:`You sent Americans to war and did not achieve victory. What was the objective, what did it cost, and why should voters accept your judgment again?`,
            attack:'The commander in chief owes the country an accounting for a failed war.',
            fact:`Wars lost: ${seed.warsLost}.`,
        });
        const active=serving?.war || career.countrySnapshot?.war;
        const initiated = [...(career.wars || [])];
        if (active && !active.resolved && !initiated.some(w=>w.adversaryId===active.adversaryId && w.outcome==='unresolved')) {
            initiated.push({...active,adversary:active.adversary?.name || active.adversaryId,outcome:'unresolved'});
        }
        for (const war of initiated) {
            liabilities.push({
                id:`record_${war.id||`war_${war.term||1}_${war.started||0}_${war.adversaryId}`}`, issue:'Foreign Policy', severity:70,
                title:`War with ${war.adversary}`,
                question:`You ${war.initiatedByEnemy?'led the response to':'chose'} war with ${war.adversary}. State the original objective, the authorization you relied on, the casualties and cost, and whether the result justified them.`,
                attack:`The president must account for the ${war.adversary} conflict and defend the decisions made.`,
                evidence:this.evidence('foreign',country,[
                    ['outcome','Recorded outcome',war.outcome || 'unresolved'], ['authorization','Authorization',war.authorization],
                    ['objective','Original objective',war.objective], ['revisedObjective','Revised objective',war.revisedObjective],
                    ['cost','Recorded cost',Number.isFinite(war.cost) ? `${war.cost.toFixed(1)} GDP points` : null],
                    ['casualties','Military casualties',Number.isFinite(war.casualties) ? `${war.casualties} thousand` : null],
                    ['civilianDeaths','American civilian deaths',Number.isFinite(war.civilianDeaths) ? `${war.civilianDeaths} million` : null]
                ]),
                 fact:`${war.casualties || 0} thousand military casualties; ${war.civilianDeaths?`${war.civilianDeaths} million American civilian deaths; `:''}cost ${Number(war.cost||0).toFixed(1)} GDP points; authorization: ${war.authorization || 'not recorded'}; objective: ${war.objective || 'not recorded'}${war.revisedObjective ? ` modified to ${war.revisedObjective}` : ''}; outcome: ${war.outcome || 'unresolved'}.`,
            });
        }
        if (seed.scandals) liabilities.push({
            id:'record_scandals', issue:'Democracy & Institutions', severity:55 + seed.scandals * 8,
            title:`${seed.scandals} White House scandal${seed.scandals === 1 ? '' : 's'}`,
            question:`Your administration faced ${seed.scandals} major scandal${seed.scandals === 1 ? '' : 's'}. What responsibility do you accept, and what safeguards would be different in a second term?`,
            attack:'The incumbent asks for four more years without accounting for the ethical record.',
            fact:`Recorded presidential scandals: ${seed.scandals}.`,
        });
        if (seed.inflation > 4) liabilities.push({
            id:'record_inflation', issue:'Economy', severity:65,
            title:`Inflation stands at ${seed.inflation.toFixed(1)}%`,
            question:`Inflation now stands at ${seed.inflation.toFixed(1)}%. Which policies helped, which made prices worse, and what changes now?`,
            attack:'Families paid the price for the administration’s economic choices.',
            fact:`Inflation at this campaign checkpoint: ${seed.inflation.toFixed(1)}%.`,
        });
        if (!seed.signatureDone && seed.signatureName) liabilities.push({
            id:'record_promise', issue:'Presidential Power', severity:62,
            title:`Unfinished promise: ${seed.signatureName}`,
            question:`You called ${seed.signatureName} the defining promise of your presidency and did not finish it. Why should voters renew that mandate?`,
            attack:`The defining promise became the defining unfinished business.`,
            fact:`Signature initiative unfinished: ${seed.signatureName}.`,
        });
        if (seed.gdp >= 2.6) achievements.push({ id:'record_growth', title:`Growth at ${seed.gdp.toFixed(1)}%`, issue:'Economy' });
        if (seed.signatureDone) achievements.push({ id:'record_signature', title:`Delivered ${seed.signatureName}`, issue:'Presidential Power' });
        if (seed.warsWon) achievements.push({ id:'record_security', title:`Won ${seed.warsWon} war${seed.warsWon === 1 ? '' : 's'}`, issue:'Foreign Policy' });
        if (seed.approval >= 53) achievements.push({ id:'record_mandate', title:`Approval at ${seed.approval}%`, issue:'Leadership' });
        const docket = {
            recordContext:[
                ...policies.filter(item => !item.attack).slice(0, 2),
                {id:'record_economic_stewardship',issue:'Economy',severity:20,title:'The economic record',question:'Which first-term economic outcomes justify another term, and which did your administration fail to improve?',fact:`Growth ${Number(seed.gdp||0).toFixed(1)}%; inflation ${Number(seed.inflation||0).toFixed(1)}%; approval ${Math.round(seed.approval||0)}%.`},
                {id:'record_delivery_review',issue:'Presidential Power',severity:20,title:'The delivery record',question:'Distinguish the promises you delivered from announcements and unfinished work. What should voters hold you to in the next term?',fact:`Signature initiative: ${seed.signatureName||'not selected'}; delivery: ${seed.signatureDone?'verified':'not verified'}; recorded campaign pledges: ${career.promises.length}.`},
            ],
            liabilities:liabilities.sort((a,b) => b.severity - a.severity),
            achievements:achievements.slice(0, 2),
            unresolved:liabilities.find(x => x.id.includes('war')) || liabilities[0] || null,
            referendum:liabilities[0] ? liabilities[0].title : 'Whether the first term earned four more years',
        };
        career.docket = docket;
        return docket;
    },

    recordQuestions(docket) {
        if (!docket) return [];
        return [...docket.liabilities,...(docket.recordContext||[])].flatMap((item, index) => [0,1,2].map(round=>{
            if (item.evidence?.category === 'policy') return this.policyQuestion(item, round, index);
            if (item.evidence?.category === 'fiscal') return this.fiscalQuestion(item, round, index);
            return {
            id:`incumbent_${item.id}_${round}`,
            family:item.id,
            topic:`Incumbent Record: ${item.issue}`,
            question:round===0?item.question:round===1?`The record on ${item.title.toLowerCase()} is now part of this campaign: ${item.fact} Which policy will you change, and what will that correction cost?`:`Voters have heard your defense of ${item.title.toLowerCase()}. What independent benchmark should decide whether that policy continues in your second term?`,
            isRecordQuestion:true,
            factCheck:item.fact,
            evidence:item.evidence,
            responses:[
                { text:`${round===0?'Here is the record I accept':round===1?'My correction starts with an honest baseline':'Use the published record as the benchmark'}: ${item.fact} ${item.id.includes('war')?'I will submit a renewed authorization with a withdrawal timetable.':'I will publish quarterly progress against this baseline.'}`, claim:{kind:'record',text:item.fact}, effects:{press:7,policy:8,suburban:5,donors:3,base:3,viral:2,authenticity:8}, riskLevel:'safe', posture:'concede' },
                { text:`${item.id.includes('war')?'I will seek a ceasefire with verifiable withdrawal terms':item.id==='record_debt'?'I will fund every new commitment and submit a recurring revenue-and-spending package':`I will appoint an independent delivery team for ${item.title.toLowerCase()}`}. ${round===0?'Give that proposal a chance.':round===1?'The first public review will be in ninety days.':'Congress should withhold the next funding tranche if we miss the benchmark.'}`, claim:{kind:'future'}, effects:{press:5,policy:7,suburban:6,donors:3,base:5,viral:3,authenticity:6}, riskLevel:'moderate', posture:'reframe' },
                { text:`The claim about ${item.title.toLowerCase()} is false. ${round===0?'Nothing in the administration’s official record supports it.':round===1?'There was no such cost to taxpayers or families.':'There is no unfinished obligation for a second term to address.'}`, claim:{kind:'deny',text:item.fact}, effects:{press:-6,policy:-4,suburban:-3,donors:1,base:7,viral:8,authenticity:-6}, riskLevel:'risky', posture:'deny' },
                { text:`Judge ${item.title.toLowerCase()} only by ${round===0?'our intentions when the decision was made':round===1?'the strongest month in the administration’s record':'the number of announcements we made'}. By that standard the policy was a complete success; the remaining costs should not count.`, claim:{kind:'selective',omits:item.fact}, effects:{press:-2,policy:1,suburban:0,donors:4,base:6,viral:5,authenticity:-2}, riskLevel:'risky', posture:'defend' },
            ],
            order:index,
            };
        }));
    },

    policyQuestion(item, round, order) {
        const { evidence, policyStatus, title } = item;
        const values = Object.fromEntries(evidence.rows.map(row => [row.key, row.value]));
        const funding = values.annualFunding ? `The budget impact is ${values.annualFunding}.` : 'The earlier fiscal record is incomplete.';
        const delivered = policyStatus === 'Delivered';
        const suspended = policyStatus === 'Suspended';
        const baseline = delivered
            ? values.coverage ? `The program reached ${values.coverage} of its intended beneficiaries.` : 'The record verifies completion. It gives no measured coverage figure.'
            : suspended ? 'The program is suspended and its original delivery schedule is on hold.'
                : `The program is still rolling out${values.implementation ? ` at ${values.implementation} implementation points` : ''}.`;
        const exchange = [
            [item.question, `${baseline} ${funding} I would defend the service we can verify and publish the work still owed.`],
            [delivered ? `The next budget has competing priorities. What evidence would justify renewing ${title} at its current funding?`
                : `A faster delivery plan for ${title} could draw capacity away from other programs. Which part would you fund first?`,
                `${funding} ${baseline} I would review current capacity with the department before moving money out of another program.`],
            [`If Congress asks to evaluate ${title} at the next public hearing, what should the auditors measure and who should report the result?`,
                `${baseline} ${funding} Ask an independent review to measure completed service and coverage, then report any gap at the next hearing.`]
        ][round];
        const pledge = delivered ? null : { id:`pledge_policy_${evidence.policyId}`, policyId:evidence.policyId,
            name:`Complete delivery of ${title}`, metric:'policy_delivery', dueMonth:item.deadline };
        const proposal = delivered ? [
            `Keep ${title} funded through the next budget review and publish what the department delivers with it.`,
            `Make renewal of ${title} conditional on an independent coverage review. Release funding on the existing schedule until the review is complete.`,
            `Have the oversight committee publish separate measures for service and reach. Let both measures guide the next appropriation for ${title}.`
        ][round] : [
            `I will ${suspended ? 'restart and complete' : 'complete delivery of'} ${title} by month ${item.deadline} of my second term. Charge it to the published budget.`,
            `My first budget would set aside staff and funding for ${title}. I will finish its rollout by month ${item.deadline} and show which resources it uses.`,
            `Run a quarterly delivery review of ${title} with a public report at each hearing. Hold me to completion by month ${item.deadline}.`
        ][round];
        const omitted = values.coverage ? 'coverage' : values.annualFunding ? 'annualFunding' : 'status';
        const deny = [
            `The published report on ${title} is wrong. Its current delivery status should be struck from the record.`,
            `I reject the budget office’s record on ${title}. Treat its published funding and capacity numbers as invalid.`,
            `The auditors have no written baseline for ${title}. Discard the report and start the evaluation from scratch.`
        ][round];
        const selective = [
            `Congress authorized ${title}. Count the authorization vote as success and leave the delivery record out of it.`,
            `Renew the appropriation for ${title} on the agency’s original forecast alone. The latest spending and service figures should carry no weight.`,
            `Judge ${title} at the hearing by its announced target. The committee should omit the agency’s current results.`
        ][round];
        return {
            id:`incumbent_${item.id}_${round}`, family:item.id, topic:'Incumbent Record: Policy Delivery',
            question:exchange[0], isRecordQuestion:true, factCheck:item.fact, evidence, order, policyStatus, policyPledge:pledge,
            responses:[
                { text:exchange[1], claim:{kind:'record',values}, effects:{press:7,policy:8,suburban:5,donors:3,base:3,viral:2,authenticity:8}, riskLevel:'safe', posture:'concede' },
                { text:proposal, claim:{kind:'future'}, ...(pledge ? {pledge} : {}), effects:{press:5,policy:7,suburban:6,donors:3,base:5,viral:3,authenticity:6}, riskLevel:'moderate', posture:'reframe' },
                { text:deny, claim:{kind:'deny',text:item.fact}, effects:{press:-6,policy:-4,suburban:-3,donors:1,base:7,viral:8,authenticity:-6}, riskLevel:'risky', posture:'deny' },
                { text:selective, claim:{kind:'selective',omits:omitted}, effects:{press:-2,policy:1,suburban:0,donors:4,base:6,viral:5,authenticity:0}, riskLevel:'risky', posture:'defend' }
            ]
        };
    },

    fiscalQuestion(item, round, order) {
        const values = Object.fromEntries(item.evidence.rows.map(row => [row.key, row.value]));
        const debt = item.id === 'record_debt';
        const baseline = [
            values.debt && `Debt stands at ${values.debt}.`,
            values.deficit && `The annualized balance stands at ${values.deficit}.`,
            values.budget && `The last budget decision${values.budgetMonth ? ` (${values.budgetMonth.toLowerCase()})` : ''} recorded: ${values.budget}`
        ].filter(Boolean).join(' ');
        const exchanges = debt ? [
            [item.question, 'Report borrowing and economic growth separately. A single ratio does not show how much new debt we took on.'],
            ['Some borrowing financed commitments that will remain in the next budget. Which commitments should face a new vote, and why?', 'Put recurring commitments through a separate review so Congress can compare their annual cost with the service delivered.'],
            ['Suppose growth slows and the debt ratio rises again. What financing risk should your next budget publish in advance?', 'Publish a lower-growth budget scenario with its debt-service estimate and show how much room it leaves for other spending.']
        ] : [
            [item.question, 'Print the full list of recurring costs and tell Congress which services those costs buy. Publish the revenue needed to sustain them.'],
            ['If a temporary funding measure expires, how would you prevent a shutdown while addressing the recurring deficit?', 'Keep services open through a recorded funding vote and negotiate recurring revenue and spending separately before it expires.'],
            ['An economic downturn could reduce revenue. What should happen to your deficit plan if the next forecast misses?', 'Protect temporary relief during the downturn and require a new public budget when revenue projections improve.']
        ];
        const corrections = [
            'Publish a funded budget, with annual revenue and spending shown separately.',
            'Require a recorded vote on permanent costs before renewing temporary appropriations.',
            'Publish a monthly balance scorecard and reopen the budget if it misses the target.'
        ];
        const pledges = [
            `I will deliver twelve consecutive balanced months by the end of term two. ${corrections[round]}`,
            `Use the next spending vote to set a lasting budget path. I commit to a full year of consecutive balanced months by the end of term two. ${corrections[round]}`,
            `Hold me to twelve balanced months in a row before I leave office. ${corrections[round]}`
        ];
        const denials = [
            'The published figures are wrong. I see no evidence to support the budget office’s first-term figures.',
            'Congress should discard the official accounting and write the next budget as though these obligations never existed.',
            'The public financial record has no valid baseline. I would reject these figures at the next hearing.'
        ];
        const omissions = [
            'Count the work we announced and leave the cost of financing it out of the assessment.',
            'Compare only the strongest month of the term and set aside the ongoing obligations.',
            'When you review the record, keep the headline number and omit the other half of the budget.'
        ];
        return {
            id:`incumbent_${item.id}_${round}`, family:item.id, topic:'Incumbent Record: Debt & Taxes',
            question:exchanges[round][0], isRecordQuestion:true, factCheck:item.fact, evidence:item.evidence, order,
            responses:[
                { text:`${baseline} ${exchanges[round][1]}`.trim(), claim:{kind:'record',values}, effects:{press:7,policy:8,suburban:5,donors:3,base:3,viral:2,authenticity:8}, riskLevel:'safe', posture:'concede' },
                { text:pledges[round], claim:{kind:'future'}, pledge:{id:'pledge_incumbent_balance',name:'Deliver twelve consecutive balanced months',metric:'balance',dueMonth:48}, effects:{press:5,policy:7,suburban:6,donors:3,base:5,viral:3,authenticity:6}, riskLevel:'moderate', posture:'reframe' },
                { text:denials[round], claim:{kind:'deny',text:item.fact}, effects:{press:-6,policy:-4,suburban:-3,donors:1,base:7,viral:8,authenticity:-6}, riskLevel:'risky', posture:'deny' },
                { text:omissions[round], claim:{kind:'selective',omits:debt ? 'deficit' : 'debt'}, effects:{press:-2,policy:1,suburban:0,donors:4,base:6,viral:5,authenticity:0}, riskLevel:'risky', posture:'defend' }
            ]
        };
    },

    factCheck(question,response) {
        const claim=response.claim;
        if (!claim || claim.kind==='future') return 'UNVERIFIABLE';
        if (claim.kind === 'record' && claim.values && question.evidence?.rows?.length) {
            const published = new Map(question.evidence.rows.map(row => [row.key, row.value]));
            const assertions = Object.entries(claim.values);
            if (!assertions.length) return 'UNVERIFIABLE';
            if (assertions.some(([key, value]) => published.has(key) && published.get(key) !== value)) return 'CONTRADICTED';
            if (assertions.some(([key]) => !published.has(key))) return 'UNVERIFIABLE';
            return assertions.length === published.size ? 'SUPPORTED' : 'MISLEADING';
        }
        if (claim.kind==='record') return claim.text===question.factCheck?'SUPPORTED':'CONTRADICTED';
        if (claim.kind==='deny' && claim.text===question.factCheck) return 'CONTRADICTED';
        if (claim.kind==='selective' && claim.omits) return 'MISLEADING';
        return 'UNVERIFIABLE';
    },

    reelectionSetPiece(week, docket) {
        if (!docket || !docket.liabilities.length) return null;
        const schedule = {
            17:{ key:'announcement', title:'The Incumbent Announcement Interview', category:'MEDIA_MOMENT' },
            25:{ key:'townhall', title:'The Record Town Hall', category:'VOTER_FORUM' },
            29:{ key:'coalition', title:'The Governing Coalition Demands Answers', category:'COALITION' },
            35:{ key:'closing_ad', title:'The Opposition’s Closing Argument', category:'ATTACK_AD' },
            39:{ key:'october', title:'October Surprise: The Unfinished Record', category:'BREAKING_NEWS' },
        };
        const gs=window.GameEngine.state, presented=gs.accountability.presentedLiabilities||(gs.accountability.presentedLiabilities=[]);
        const item=docket.liabilities.find(x=>!presented.includes(x.id));
        if(!item || week<17 || week>40) return null;
        const slot = schedule[week] || {key:`review_${week}`,title:`Record review: ${item.title}`,category:'VOTER_FORUM'};
        presented.push(item.id);
        return {
            id:`reelection_${slot.key}_${item.id}`,
            title:slot.title,
            category:slot.category,
            isBreakingNews:true,
            isAccountability:true,
            liabilityId:item.id,
            description:`${item.attack} ${item.question}`,
            choices:[
                { text:'Defend the decision and publish the complete record', effects:{ approval:1, debateSkill:2, authenticity:2, mediaScore:1 }, riskLevel:'moderate', outcomeText:`You confront the charge directly. ${item.fact}` },
                { text:'Accept responsibility and offer a measurable correction', effects:{ approval:2, persuadableSupport:3, baseTurnout:-1, authenticity:3 }, riskLevel:'safe', outcomeText:'The concession costs pride but wins credibility with undecided voters.' },
                { text:'Reframe the tradeoff and challenge the opponent’s alternative', effects:{ baseTurnout:2, mediaScore:2, persuadableSupport:1, scandalVulnerability:1 }, riskLevel:'risky', outcomeText:'The contrast rallies supporters; fact-checkers keep testing the underlying claim.' },
            ],
            factCheck:item.fact,
        };
    },

    headlineKey(text) {
        return String(text || '').toLowerCase().replace(/\d+(?:\.\d+)?/g, '#').replace(/\s+/g, ' ').trim();
    },
};
