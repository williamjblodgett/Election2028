/** Stateful, authored scenario chains. Stages never replay within a career. */
window.NarrativeDirector = {
    arcs:[
        {id:'bond_market',title:'The cost of borrowing',phase:'presidency',gap:5,eligible:(gs,p)=>p.month>=6 && p.fiscal.deficit>6,nodes:[
            ['Bond auctions weaken','Investors demand a credible response to the recurring deficit.', ['Publish a funded revenue package','revenue',1],['Preserve the agenda and accept higher debt service','borrowing',1]],
            ['The coalition objects','Members who supported your budget now oppose its revenue provisions.', ['Negotiate targeted spending offsets','cuts',1],['Protect every program and dilute the package','revenue',-1]],
            ['The first implementation review','The fiscal office finds that promised savings are arriving slowly.', ['Fund independent implementation audits','trust',4],['Accelerate reductions before the audit is complete','cuts',1]],
            ['The market verdict','Your financing choices have become a defining election issue.', ['Publish the complete borrowing and service-cost record','trust',5],['Promise a new tax cut to change the subject','revenue',-1]],
        ]},
        {id:'mission_creep',title:'A mission without an ending',phase:'presidency',gap:2,eligible:(gs,p)=>!!p.war&&!p.war.resolved,nodes:[
            ['The objective expands','Commanders request authority beyond the original mission.', ['Keep the authorized objective and request a public review','trust',3],['Expand the mission and accept the added burden','war_expand',1]],
            ['The coalition fractures','An ally demands a withdrawal benchmark before renewing support.', ['Offer a verifiable withdrawal timetable','diplomacy',5],['Keep the timetable open and reinforce the deployment','war_expand',1]],
            ['The casualty hearing','Congress calls families and commanders to testify about the mission.', ['Release the cost and casualty ledger and attend the hearing','trust',4],['Seek a closed hearing and protect operational flexibility','trust',-3]],
            ['The exit decision','The country needs a decision on whether the mission continues.', ['Authorize negotiations using the existing battlefield position','peace',1],['Continue the mission under a renewed cost review','war_expand',1]],
        ]},
        {id:'coalition_bargain',title:'The nomination bargain',phase:'primary',gap:2,eligible:gs=>gs.week>=4,nodes:[
            ['Organizers ask for a seat','A coalition can provide volunteers, but wants influence over your platform.', ['Publish a policy agreement with measurable commitments','base',4],['Accept volunteers without promising a policy change','persuasion',2]],
            ['Donors question the bargain','A donor group worries that your coalition agreement will raise costs.', ['Defend the agreement and accept a smaller fundraising haul','cash',-100000],['Narrow the promise and face an organizer backlash','base',-3]],
            ['A rival offers an endorsement','The endorsement comes with a request for convention influence.', ['Offer a transparent platform committee role','base',3],['Decline the bargain and make a direct appeal to voters','persuasion',3]],
            ['The convention test','Volunteers compare your final platform with the original agreement.', ['Publish the negotiated commitments and who will implement them','base',4],['Prioritize message unity over a detailed public agreement','persuasion',2]],
        ]},
        {id:'delivery_failure',title:'A law is not a delivered result',phase:'presidency',gap:3,eligible:(gs,p)=>p.policies.some(x=>!x.effectsApplied && !x.rollout?.suspended),nodes:[
            ['Procurement falls behind','A signature program has legal authority but too few contracts in operation.', ['Assign an accountable delivery team and publish milestones','delivery',12],['Launch the announcement campaign before contracts are ready','approval',2]],
            ['The inspector finds weak controls','A review identifies procurement shortcuts and uneven access.', ['Slow the rollout to repair the controls','trust',4],['Keep the rollout moving and accept additional audit risk','trust',-3]],
            ['Governors demand flexibility','States say federal requirements are delaying implementation.', ['Allow measured waivers with shared reporting standards','delivery',10],['Retain uniform rules and add federal delivery staff','delivery',6]],
            ['The household outcome review','Officials must distinguish spending money from delivering the service.', ['Publish completion rates and unfinished obligations','trust',5],['Claim victory from the appropriations total alone','trust',-5]],
        ]},
        {id:'succession',title:'Who inherits the coalition?',phase:'presidency',gap:4,eligible:(gs,p)=>p.term===2&&p.month>=25,nodes:[
            ['The first exploratory committee','A senior ally starts preparing to succeed you.', ['Set a public separation between government and campaign work','trust',3],['Use your influence to discourage an early challenge','approval',2]],
            ['The vice president asks for your backing','Other cabinet figures want a neutral nomination contest.', ['Stay neutral and insist on continued governing duties','trust',3],['Endorse the vice president and accept factional resistance','approval',-2]],
            ['A cabinet contender misses delivery targets','Their campaign travel is interfering with department work.', ['Require a resignation or a return to full-time governing','trust',4],['Delegate their portfolio and retain a political ally','delivery',-8]],
            ['The successor’s platform diverges','Your party nominee proposes reversing part of your legacy.', ['Defend the record while preparing an orderly handoff','trust',5],['Demand a public promise to preserve every initiative','approval',-3]],
        ]},
        {id:'recovery_legitimacy',title:'Rebuild the country and its consent',phase:'presidency',gap:3,eligible:(gs,p)=>p.collapse.active || p.world.nuclearExchanges>0,nodes:[
            ['The emergency distribution dispute','Governors accuse the center of favoring loyal regions.', ['Publish an aid formula based on need and access','recovery',7],['Concentrate aid where federal logistics are strongest','recovery',4]],
            ['Local authorities defy an order','A damaged region no longer trusts the national chain of command.', ['Negotiate a constitutional continuity compact','trust',6],['Expand emergency enforcement to restore compliance','trust',-5]],
            ['Displaced voters need representation','Election workers cannot reach many temporary communities.', ['Fund secure registration and accessible voting locations','trust',7],['Prioritize infrastructure while requesting narrowly limited delays','recovery',5]],
            ['The legitimacy review','Recovery must end in accountable civilian government, not permanent emergency rule.', ['Publish a sunset plan and independent recovery audit','recovery',8],['Retain exceptional authority until every target is met','trust',-6]],
        ]},
    ],
    next(gs=window.GameEngine.state, requestedPhase) {
        if (!gs) return null;
        const p=gs.presidency;
        const phase=requestedPhase ?? (p&&!p.over && (!gs.concurrentCampaign || window.GameUI?.currentScreen==='presidency')?'presidency':gs.phase);
        if (phase === 'presidency' && (!p || p.over)) return null;
        if (gs.narrative?.pending?.phase === phase) return gs.narrative.pending;
        const clock=phase==='presidency'?(p.term-1)*48+(p.month||1):gs.week;
        for(const arc of this.arcs) {
            if (arc.phase!==phase) continue;
            const progress=gs.narrative?.arcs?.[arc.id] || {stage:0,last:-100};
            if(progress.stage>=arc.nodes.length || clock-progress.last<arc.gap) continue;
            if(progress.stage===0 && !arc.eligible(gs,p)) continue;
            const subject = progress.subject || this.subjectFor(arc.id, p);
            return {arc:arc.id,stage:progress.stage,clock,phase,...(subject ? {subject} : {})};
        }
        return null;
    },
    subjectFor(arcId, p) {
        if (arcId === 'mission_creep' && p?.war) return {id:p.war.id, name:p.war.adversary.name};
        if (arcId === 'delivery_failure') {
            const policy = p?.policies.find(item=>!item.effectsApplied && !item.rollout?.suspended);
            if (policy) return {id:policy.id, name:policy.name || 'the public program'};
        }
        return null;
    },
    view(entry, gs=window.GameEngine.state) {
        const arc = this.arcs.find(item=>item.id===entry?.arc);
        const node = arc?.nodes[entry.stage];
        if (!node) return null;
        const p = gs.presidency;
        const progress = gs.narrative?.arcs?.[arc.id];
        const subject = entry.subject || progress?.subject;
        const previous = progress?.previousChoice;
        let [title, description, ...choices] = node;

        if (arc.id === 'mission_creep' && subject) {
            if (!p.war || p.war.id !== subject.id || p.war.resolved) {
                title = 'The post-conflict review';
                description = `The conflict with ${subject.name} has ended. Congress is reviewing its costs and outstanding obligations.`;
                choices = [['Publish costs and open a review of recovery obligations','trust',4],
                    ['Negotiate a civilian recovery agreement with partners','diplomacy',5]];
            } else {
                description = `The conflict with ${subject.name} continues. ${description}`;
            }
        }
        if (arc.id === 'delivery_failure' && subject) {
            const policy = p.policies.find(item=>item.id===subject.id);
            if (policy?.rollout?.suspended && !policy.effectsApplied) {
                title = 'Congress reviews a suspended program';
                description = `${subject.name} remains suspended. Congress requests an account of work completed and spending put on hold.`;
                choices = [['Publish progress and revised costs before asking to resume','trust',4],
                    ['Keep the pause in place and waive the reporting review','trust',-2]];
            } else if (policy?.effectsApplied && entry.stage > 0) {
                title = entry.stage === 3 ? 'The service outcome review' : 'An expansion request';
                description = `${subject.name} reached its implementation target. Lawmakers now want evidence that the service is reaching households.`;
                choices = [['Audit access and publish outcomes before expanding','trust',4],
                    ['Expand the service with a recurring funding commitment','policy_funding',.3]];
            } else {
                description = `${subject.name} is the subject of this review. ${description}`;
            }
        }
        if (arc.id === 'bond_market' && entry.stage === 1) {
            description = previous === 0
                ? 'Coalition members support lower borrowing but object to who pays under the revenue package.'
                : 'You kept the agenda intact. Higher financing costs now threaten space for some of those commitments.';
            if (previous === 1) choices = [['Raise new revenue to cover higher financing costs','revenue',1],
                ['Reduce scheduled domestic spending to protect services already operating','cuts',1]];
        }
        if (arc.id === 'succession' && entry.stage >= 2) {
            description = previous === 1
                ? `Your last choice gave one faction a larger role. ${description}`
                : `Your last choice kept the government at arm’s length from the succession campaign. ${description}`;
        }
        if (entry.stage > 0 && progress?.previousLabel) {
            description = `${description} Previous decision: ${progress.previousLabel}.`;
        }
        return {arc, title, description, choices, subject};
    },
    resolve(entry,choiceIndex) {
        const gs=window.GameEngine.state, p=gs.presidency;
        if (!entry || ![0,1].includes(choiceIndex)) return {ok:false};
        const expected=p?.pendingEvent?.kind==='narrative' ? p.pendingEvent.entry : this.next(gs, entry.phase);
        if(!expected || ['arc','stage','clock','phase'].some(k=>expected[k]!==entry[k])) return {ok:false};
        const view = this.view(expected, gs);
        if (!view) return {ok:false};
        const {arc, title, choices, subject} = view;
        const choice = choices[choiceIndex];
        if(arc.phase==='presidency' && (!p || p.over)) return {ok:false};
        gs.narrative=gs.narrative || {arcs:{},history:[]};
        const old=gs.narrative.arcs[arc.id] || {stage:0};
        if(old.stage!==entry.stage) return {ok:false};
        const [,effect,value]=choice;
        if(effect==='revenue') p.fiscal.revenueAdjustment=(p.fiscal.revenueAdjustment||0)+value;
        if(effect==='cuts') p.fiscal.spendingAdjustment=Math.max(-4,(p.fiscal.spendingAdjustment||0)-value);
        if(effect==='borrowing') {p.fiscal.debt+=value;window.CareerSystem.fiscalEntry('Financing concession',value,title);}
        if(effect==='trust') p.institutions.trust=Math.max(0,Math.min(100,p.institutions.trust+value));
        if(effect==='diplomacy') p.diplomaticStanding=Math.min(100,p.diplomaticStanding+value);
        if(effect==='approval') p.approval=Math.max(15,Math.min(80,p.approval+value));
        if(effect==='recovery') p.collapse.recovery=Math.min(100,p.collapse.recovery+value);
        if(effect==='war_expand' && p.war&&!p.war.resolved) {
            p.war.revisedObjective = 'Stabilization mission';
            p.war.escalations++;
            p.fiscal.debt += .8;
            p.war.cost = Math.round((p.war.cost + .8) * 10) / 10;
            window.CareerSystem.fiscalEntry('Mission expansion',.8,title);
        }
        if(effect==='peace' && p.war&&!p.war.resolved) window.WarSystem.negotiate();
        if(effect==='delivery') {
            const policy = p.policies.find(x=>!x.effectsApplied && !x.rollout?.suspended && (!subject || x.id===subject.id));
            if (policy) policy.implementation=Math.max(0,Math.min(99,policy.implementation+value));
        }
        if (effect === 'policy_funding') {
            const policy = p.policies.find(item=>item.id === subject?.id);
            const system = window.PresidencySystem;
            const bill = system.BILLS.find(item=>item.id === policy?.id);
            if (bill) {
                policy.rollout ||= system.createRollout(bill);
                policy.rollout.annualFunding = Math.round((policy.rollout.annualFunding + value) * 100) / 100;
                p.fiscal.policyAnnual += value;
                const summary = system.policySummary(p, policy);
                window.CareerSystem.fiscalEntry(`Expansion: ${policy.name}`,0,title,{
                    policyId:policy.id, annualFunding:summary.annualFunding, fundingDelta:value,
                });
                window.CareerSystem.record('policy_oversight',{
                    policyId:policy.id,title:policy.name,choiceId:'expand',choice:choice[0],
                    status:summary.status,annualFunding:summary.annualFunding,fundingDelta:value,
                    implementation:summary.implementation,coverage:summary.coverage,risk:summary.risk,
                });
            }
        }
        if(effect==='base') gs.campaign.enthusiasm=Math.max(0,Math.min(100,gs.campaign.enthusiasm+value));
        if(effect==='persuasion') gs.campaign.persuadableSupport=Math.max(0,Math.min(100,gs.campaign.persuadableSupport+value));
        if(effect==='cash') window.CampaignFinance.post(value,'narrative',{}, {mandatory:true});
        gs.narrative.arcs[arc.id]={stage:entry.stage+1,last:entry.clock,subject,
            previousChoice:choiceIndex,previousLabel:choice[0]};
        gs.narrative.pending=null;
        const recorded = {...expected,title,choice:choice[0],effect,value};
        gs.narrative.history.push(recorded);
        window.CareerSystem.record('narrative_decision',recorded);
        if (arc.phase === 'presidency') {
            window.Simulation.refreshBudget(p);
            window.Simulation.receipt(p,title,choice[0]);
        }
        if(p?.pendingEvent?.kind==='narrative') {p.pendingEvent=null;window.Simulation.completeMonth();}
        window.SaveStore?.save();return{ok:true};
    },
};
