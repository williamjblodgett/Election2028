/* Read-only player view of evidence actually recorded in this career. */
(function () {
    const categories = {
        policy:'Policy and delivery', fiscal:'Finances', foreign:'Foreign affairs',
        oversight:'Crises and oversight', promises:'Promises', campaign:'Campaign and debates',
        elections:'Elections', governing:'Other governing decisions',
    };
    const statuses = {
        ACTIVE:'Open', DELIVERED:'Delivered', BROKEN:'Missed deadline', UNFINISHED:'Unfinished',
        NOT_APPLICABLE:'No term served', CONTINGENT:'Conditional',
    };
    const sections = { overview:'Overview', promises:'Promises', timeline:'Timeline', issues:'Election issues' };
    const monthFormat = new Intl.DateTimeFormat('en-US', { month:'long', year:'numeric', timeZone:'UTC' });
    const exactFormat = new Intl.DateTimeFormat('en-US', { month:'short', day:'numeric', year:'numeric', timeZone:'UTC' });
    const currency = new Intl.NumberFormat('en-US', { style:'currency', currency:'USD', maximumFractionDigits:0 });
    const empty = 'No matching entries were recorded in this career.';
    const list = entries => Array.isArray(entries) ? entries : [];
    const titleCase = value => String(value || '').replace(/[_-]/g, ' ').replace(/\b[a-z]/g, char => char.toUpperCase());
    const measure = (value, unit='', digits=1) => Number.isFinite(value) ? `${value.toFixed(digits)}${unit}` : 'Not recorded';
    const join = values => values.filter(value => value !== '' && value != null).join(' · ');

    function el(tag, text, className) {
        const node = document.createElement(tag);
        if (text != null) node.textContent = text;
        if (className) node.className = className;
        return node;
    }

    function button(text, listener, className='btn btn-sm') {
        const control = el('button', text, className);
        control.type = 'button';
        control.addEventListener('click', listener);
        return control;
    }

    function select(label, options, selected) {
        const container = el('label', label, 'career-record-filter');
        const control = el('select');
        control.setAttribute('aria-label',label);
        for (const [value, caption] of options) {
            const option = el('option', caption);
            option.value = value;
            control.append(option);
        }
        control.value = selected;
        if (control.selectedIndex < 0) control.selectedIndex = 0;
        container.append(control);
        return { container, control };
    }

    function governingMonth(term, month) {
        if (![1,2].includes(term) || !Number.isInteger(month) || month < 1 || month > 49) return null;
        return new Date(Date.UTC(2029 + (term-1)*4, month-1, 20));
    }

    function timing(entry, category) {
        const campaign = ['campaign','reelection'].includes(entry.phase) ||
            (entry.phase !== 'presidency' && (category === 'campaign' || entry.type === 'pledge_made'));
        if (category === 'elections' && Number.isInteger(entry.year)) {
            const date = window.Simulation.electionDate(entry.year);
            return { date:+date, year:entry.year, label:exactFormat.format(date) };
        }
        if (campaign && Number.isInteger(entry.week) && entry.week >= 1 && entry.week <= 40) {
            const year = entry.campaignYear || (entry.phase === 'reelection' || entry.term > 0 ? 2032 : 2028);
            const date = window.Simulation.campaignDate({ isIncumbentRun:year === 2032, totalWeeks:40, week:entry.week });
            return { date:+date, year, label:`${year} campaign · Week ${entry.week} · ${exactFormat.format(date)}` };
        }
        const date = governingMonth(entry.term, entry.month);
        if (date) return { date:+date, year:date.getUTCFullYear(), label:`Term ${entry.term} · ${monthFormat.format(date)}` };
        if ([1,2].includes(entry.term) && Number.isInteger(entry.quarter) && entry.quarter > 0 && entry.quarter <= 16) {
            const start = governingMonth(entry.term, (entry.quarter-1)*3+1);
            return { date:+start, year:start.getUTCFullYear(), label:`Term ${entry.term} · Quarter ${entry.quarter}` };
        }
        return { date:0, year:null, label:'Date unavailable' };
    }

    function decisionStory(entry) {
        const result = entry.result || {};
        const policyId = entry.policyId || result.bill?.id;
        const title = entry.title || entry.name;
        const detail = entry.detail || entry.summary || entry.text;
        switch (entry.type) {
            case 'maintain_course':
                return { category:'governing', title:'Maintained course', routine:true };
            case 'campaign_action': {
                const state = window.StateData.find(state => state.id === entry.stateId);
                const topic = entry.command === 'activity' ? titleCase(entry.activity) : titleCase(entry.command);
                return { category:'campaign', title:join([topic, state?.name]), detail:Number.isFinite(entry.cost) && entry.cost ? `Campaign cost ${currency.format(entry.cost)}` : '' };
            }
            case 'debate_answer':
                return { category:'campaign', title:title || 'Debate answer', detail, status:entry.verdict,
                    evidence:list(entry.evidence?.rows), policyId };
            case 'campaign_event_dismissed':
                return { category:'campaign', title:'Optional campaign event dismissed', routine:true };
            case 'campaign_event':
            case 'campaign_event_choice':
                return { category:'campaign', title:title || 'Campaign event', detail:detail || entry.choice };
            case 'pledge_made':
            case 'pledge_outcome':
                return { category:'promises', title:title || entry.promiseName || 'Campaign pledge',
                    detail:join([detail,entry.result,Number.isFinite(entry.progress?.current) && Number.isFinite(entry.progress?.target) ?
                        `${entry.progress.current}/${entry.progress.target} ${entry.progress.label || 'verified milestones'}` : '']),
                    status:statuses[entry.status] || entry.status, policyId, promiseId:entry.promiseId };
            case 'policy_enacted':
            case 'policy_oversight':
            case 'policy_delivered':
                return {
                    category:'policy',
                    title:join([titleCase(entry.type), title]),
                    detail:join([
                        detail || entry.choice, entry.planLabel,
                        Number.isFinite(entry.annualFunding) ? `Recurring budget impact ${measure(entry.annualFunding,'% of GDP',2)}` : '',
                        Number.isFinite(entry.coverage) ? `Coverage ${measure(entry.coverage,'%',0)}` : '',
                    ]),
                    status:entry.status,
                    policyId,
                };
            case 'governing_action':
                // Signed orders and authorized wars already have distinct evidence entries.
                if (entry.action === 'eo' || entry.action === 'declarewar') return null;
                if (entry.action === 'bill') {
                    return { category:'policy', title:join([result.passed ? 'Bill signed' : 'Bill failed', result.bill?.name]), policyId,
                        detail:join([Number.isFinite(result.house) ? `House ${result.house}/435` : '', Number.isFinite(result.senate) ? `Senate ${result.senate}/100` : '']) };
                }
                return { category:'governing', title:title || ({
                    barnstorm:'Addressed the country', diplomacy:'Made a foreign tour', initiative:'Advanced the signature initiative',
                    reopen:'Reopened the government', warposture:'Set the next war posture',
                }[entry.action] || titleCase(entry.action)), detail:detail || result.move?.text };
            case 'executive_order':
                return { category:'policy', title:join(['Executive order', title]) };
            case 'war_authorization':
                return { category:'foreign', title:`War authorization · ${entry.adversary || 'Recorded conflict'}`, detail:join([entry.authorization, entry.objective]) };
            case 'war_outcome':
            case 'nuclear_exchange':
                return { category:'foreign', title:join([entry.type === 'war_outcome' ? 'Conflict outcome' : 'Strategic exchange', entry.adversary]), detail:join([
                    entry.outcome, entry.authorization, entry.objective,
                    Number.isFinite(entry.cost) ? `${entry.cost.toFixed(1)} GDP points in recorded costs` : '',
                    Number.isFinite(entry.casualties) ? `${entry.casualties.toFixed(1)}k military casualties` : '',
                    Number.isFinite(entry.civilianDeaths) && entry.civilianDeaths > 0 ? `${entry.civilianDeaths}M civilian deaths` : '',
                ]) };
            case 'foreign_affairs':
                return { category:'foreign', title:'Diplomatic action', detail };
            case 'crisis_response':
            case 'scandal_response':
                return { category:'oversight', title:title || titleCase(entry.type), detail:detail || entry.choice || titleCase(entry.response), status:typeof entry.success === 'boolean' ? (entry.success ? 'Succeeded' : 'Failed') : '' };
            case 'narrative_decision':
                return { category:entry.phase === 'campaign' ? 'campaign' : 'oversight', title:title || 'Scenario decision', detail:entry.choice || detail };
            case 'midterms':
                return { category:'elections', title:'Midterm results', detail:join([Number.isFinite(entry.senate) ? `Senate ${entry.senate}/100` : '', Number.isFinite(entry.house) ? `House ${entry.house}/435` : '']) };
            case 'contingent_election':
                return { category:'elections', title:'Contingent election resolution', detail:entry.agreement };
            case 'term_ended':
                return { category:'governing', title:'Term ended', detail:titleCase(entry.reason) };
            default:
                return { category:'governing', title:title || titleCase(entry.type) || 'Recorded decision', detail };
        }
    }

    function electionLabel(election) {
        return { player:'Won', opponent:'Lost', pending:'Contingent outcome pending' }[election.winner] || 'Outcome not recorded';
    }

    function chronology(career={}) {
        const decisions = list(career.decisions);
        const policyEnactments = new Set(decisions.filter(entry => entry.type === 'policy_enacted').map(entry => entry.policyId).filter(Boolean));
        const rows = decisions.flatMap((entry, index) => {
            if (entry.type === 'governing_action' && entry.result?.passed && policyEnactments.has(entry.result?.bill?.id)) return [];
            const story = decisionStory(entry);
            return story ? [{...story, ...timing(entry, story.category), index}] : [];
        });
        const warDecisions = decisions.filter(entry => ['war_outcome','nuclear_exchange'].includes(entry.type));
        for (const war of list(career.wars)) {
            if (warDecisions.some(entry => (war.id && entry.id === war.id) ||
                (entry.adversary === war.adversary && entry.ended === war.ended && entry.outcome === war.outcome))) continue;
            const story = decisionStory({ ...war, type:'war_outcome' });
            rows.push({ ...story, ...timing({term:war.endedTerm,month:war.ended}, 'foreign'), index:rows.length+decisions.length });
        }
        for (const entry of list(career.fiscal)) {
            rows.push({
                ...timing(entry,'fiscal'), index:rows.length+decisions.length, category:'fiscal',
                title:entry.source || 'Fiscal entry', detail:entry.detail === entry.source ? '' : entry.detail,
                status:Number.isFinite(entry.debtAfter) ? `Debt ${measure(entry.debtAfter,'% of GDP')}` : '',
                policyId:entry.policyId,
                routine:entry.source === 'Monthly budget and GDP',
            });
        }
        for (const entry of list(career.elections)) {
            rows.push({ ...timing(entry,'elections'), index:rows.length+decisions.length,
                category:'elections', title:`${entry.year || 'Recorded'} presidential election`,
                detail:join([electionLabel(entry), Number.isFinite(entry.playerEV) ? `${entry.playerEV} electoral votes` : '']) });
        }
        return rows.sort((a,b) => b.date - a.date || b.index - a.index);
    }

    function overview(panel, career) {
        panel.append(el('h4','Election results'));
        if (!list(career.elections).length) panel.append(el('p','No presidential election has been recorded.','career-record-muted'));
        for (const election of list(career.elections)) {
            panel.append(el('p',join([
                election.year, electionLabel(election),
                Number.isFinite(election.playerEV) ? `${election.playerEV} electoral votes` : '',
                Number.isFinite(election.popularVote?.player) ? `${measure(election.popularVote.player,'%')} popular vote` : '',
            ]),'career-record-outcome'));
        }
        panel.append(el('h4','Terms of office'));
        if (!list(career.termSummaries).length) panel.append(el('p','No completed term has been recorded.','career-record-muted'));
        for (const term of list(career.termSummaries)) {
            panel.append(el('p',join([
                Number.isInteger(term.term) ? `Term ${term.term}` : 'Recorded term',
                {completed:'Completed',removed:'Removed from office',extinction:'Ended after population loss'}[term.ending] || 'Term summary',
                Number.isFinite(term.laws) ? `${term.laws} laws` : '',
                Number.isFinite(term.debt) ? `Debt ${measure(term.debt,'% of GDP')}` : '',
            ]),'career-record-outcome'));
        }
        panel.append(el('h4','Annual governing outcomes'));
        const years = list(career.annualSnapshots).filter(snapshot => Number.isInteger(snapshot.year));
        if (!years.length) {
            panel.append(el('p','No annual governing outcomes have been recorded.','career-record-muted'));
            return;
        }
        const grid = el('div',null,'career-record-years');
        for (const snapshot of years) {
            const article = el('article',null,'career-record-entry');
            article.append(el('h5',snapshot.year));
            article.append(evidenceList([
                { label:'Approval', value:measure(snapshot.approval,'%',0) },
                { label:'GDP growth', value:measure(snapshot.economy?.gdp,'%') },
                { label:'Debt / GDP', value:measure(snapshot.debt,'%') },
                { label:'Population', value:measure(snapshot.population,'M') },
                { label:'Stability', value:snapshot.stability || 'Not recorded' },
            ]));
            grid.append(article);
        }
        panel.append(grid);
    }

    function evidenceList(rows) {
        const facts = el('dl',null,'career-record-facts');
        for (const row of rows) {
            facts.append(el('dt',row.label),el('dd',row.value ?? 'Not recorded'));
        }
        return facts;
    }

    function renderPromises(panel, state, go) {
        const career = state.career || {};
        const promises = list(career.promises);
        if (!promises.length) {
            panel.append(el('p','No campaign pledges or signature initiatives have been recorded.','career-record-muted'));
            return;
        }
        const listNode = el('div',null,'career-record-entries');
        for (const promise of promises.slice().reverse()) {
            const article = el('article',null,'career-record-entry');
            const activeTerm = state.presidency?.term === promise.term ? state.presidency : null;
            const savedTerm = career.countrySnapshot?.term === promise.term ? career.countrySnapshot : null;
            const status = statuses[promise.status] || promise.status || 'Status not recorded';
            const pendingMandate = promise.status === 'ACTIVE' && !activeTerm && !savedTerm;
            const badge = el('span',pendingMandate ? 'Pending term' : status,'career-record-status');
            badge.dataset.status = promise.status || '';
            article.append(el('h4',promise.name || 'Recorded promise'),badge);
            const due = governingMonth(promise.term,promise.dueMonth);
            const resolved = governingMonth(promise.term,promise.resolvedMonth);
            const dates = join([
                [1,2].includes(promise.term) ? `Term ${promise.term}` : '',
                due ? `Due ${monthFormat.format(due)}` : 'Deadline not recorded',
                resolved ? `Resolved ${monthFormat.format(resolved)}` : '',
            ]);
            article.append(el('p',dates,'career-record-muted'));

            const progress = (activeTerm || savedTerm || promise.progressAtResolution)
                ? window.CareerSystem.promiseProgress?.(promise,activeTerm || savedTerm) : null;
            if (progress && Number.isFinite(progress.current) && Number.isFinite(progress.target) && progress.target > 0) {
                const label = progress.label || 'Verified milestone';
                article.append(el('p',`${label} · ${progress.current} / ${progress.target}`,'career-record-progress-text'));
                const meter = el('progress');
                meter.max = progress.target;
                meter.value = Math.max(0,Math.min(progress.target,progress.current));
                meter.setAttribute('aria-label',label);
                article.append(meter);
                if (progress.detail && progress.detail !== promise.result) article.append(el('p',progress.detail,'career-record-muted'));
            } else {
                article.append(el('p',progress?.detail || (pendingMandate ? 'Progress can be measured after this term begins.' : 'No measured milestone was saved for this promise.'),'career-record-muted'));
            }
            if (promise.result) article.append(el('p',`Recorded result · ${promise.result}`));
            const hasPledgeEvents = list(career.decisions).some(row => row.promiseId === promise.id);
            if (hasPledgeEvents) article.append(button('View pledge history',() => go('timeline',{promiseId:promise.id})));
            if (promise.policyId) article.append(button('View policy record',() => go('timeline',{policyId:promise.policyId})));
            listNode.append(article);
        }
        panel.append(listNode);
    }

    function renderTimeline(panel, career, initial) {
        const entries = chronology(career);
        const years = [...new Set(entries.map(entry => entry.year).filter(Number.isInteger))].sort((a,b) => b-a);
        const filters = el('div',null,'career-record-filters');
        const category = select('Category',[['all','All categories'],...Object.entries(categories)],initial.category || 'all');
        const year = select('Year',[['all','All years'],...years.map(value => [String(value),value])],String(initial.year || 'all'));
        const labels = el('label','Include routine entries','career-record-toggle');
        const routine = el('input');
        routine.type='checkbox';
        labels.prepend(routine);
        filters.append(category.container,year.container,labels);
        const linked = el('div',null,'career-record-linked');
        let policyId = initial.policyId, promiseId = initial.promiseId;
        if (policyId || promiseId) {
            linked.append(el('span',policyId ? 'Linked policy records' : 'Linked pledge records'));
            linked.append(button('Clear linked record filter',() => {
                policyId = null; promiseId = null; linked.replaceChildren(); refresh();
                category.control.focus({ preventScroll:true });
            }));
        }
        const count = el('p',null,'career-record-muted');
        count.setAttribute('role','status');
        const results = el('ol',null,'career-record-timeline');
        let limit = 12;
        const more = button('Show earlier entries',() => {
            const next = limit;
            limit += 12;
            renderRows();
            results.children[next]?.focus({ preventScroll:true });
        });
        panel.append(filters,linked,count,results,more);

        function renderRows() {
            const visible = entries.filter(entry =>
                (category.control.value === 'all' || entry.category === category.control.value) &&
                (year.control.value === 'all' || String(entry.year) === year.control.value) &&
                (!policyId || entry.policyId === policyId) && (!promiseId || entry.promiseId === promiseId) &&
                (routine.checked || !entry.routine || category.control.value === 'fiscal'));
            count.textContent = visible.length ? `Showing ${Math.min(limit,visible.length)} of ${visible.length} entries` : empty;
            results.replaceChildren();
            for (const entry of visible.slice(0,limit)) {
                const row = el('li',null,'career-record-entry');
                row.tabIndex = -1;
                row.append(el('p',join([entry.label,categories[entry.category]]),'career-record-muted'));
                row.append(el('h4',entry.title));
                if (entry.status) row.append(el('span',entry.status,'career-record-status'));
                if (entry.detail) row.append(el('p',entry.detail));
                if (entry.evidence?.length) {
                    const facts = el('details');
                    facts.append(el('summary','Evidence cited'),evidenceList(entry.evidence));
                    row.append(facts);
                }
                results.append(row);
            }
            more.hidden = visible.length <= limit;
        }
        function refresh() { limit = 12; renderRows(); }
        for (const control of [category.control,year.control,routine]) control.addEventListener('change',refresh);
        renderRows();
    }

    function renderIssues(panel, docket, initial, go) {
        const cases = [
            ...list(docket?.liabilities), ...list(docket?.achievements), ...list(docket?.recordContext),
        ];
        if (!cases.length) {
            panel.append(el('p','No election issues have been recorded yet. Your governing decisions are available in the timeline.','career-record-muted'));
            return;
        }
        const issue = select('Issue',cases.map(item => [item.id,item.title]),initial.issueId || cases[0].id);
        const article = el('article',null,'career-record-entry');
        panel.append(issue.container,article);
        const refresh = () => {
            const item = cases.find(entry => entry.id === issue.control.value) || cases[0];
            article.replaceChildren(el('h4',item.title));
            const evidence = item.evidence;
            const rows = list(evidence?.rows).filter(row => row.label && row.value != null);
            if (rows.length) article.append(evidenceList(rows));
            else if (item.fact) article.append(el('p',item.fact));
            if (!evidence) return;
            const date = governingMonth(evidence.term,evidence.month);
            if (date) article.append(el('p',`Recorded ${monthFormat.format(date)}`,'career-record-muted'));
            if (Object.hasOwn(categories,evidence.category)) article.append(button('View related timeline',() => go('timeline',{
                category:evidence.policyId ? 'all' : evidence.category, policyId:evidence.policyId,
            })));
        };
        issue.control.addEventListener('change',refresh);
        refresh();
    }

    window.CareerRecordView = {
        chronology,
        mount(root,state,initialSection='overview',initialFilters={}) {
            const career = state.career || {};
            const controls = el('nav',null,'career-record-tabs');
            controls.setAttribute('aria-label','Career record sections');
            const panel = el('section',null,'career-record-panel');
            const tabs = {};
            function go(section, filters={}, focus=false) {
                const active = Object.hasOwn(sections,section) ? section : 'overview';
                for (const [key,control] of Object.entries(tabs)) control.setAttribute('aria-pressed',String(key === active));
                panel.setAttribute('aria-label',sections[active]);
                panel.replaceChildren();
                if (active === 'overview') overview(panel,career);
                else if (active === 'promises') renderPromises(panel,state,link);
                else if (active === 'timeline') renderTimeline(panel,career,filters);
                else renderIssues(panel,state.accountability?.docket || career.docket,filters,link);
                panel.scrollTop = 0;
                if (focus) tabs[active].focus({ preventScroll:true });
            }
            // A linked detail button leaves the prior panel, so focus returns to
            // the selected section's stable control.
            const link = (section, filters) => go(section,filters,true);
            for (const [key,label] of Object.entries(sections)) {
                tabs[key] = button(label,() => go(key));
                tabs[key].dataset.careerSection = key;
                controls.append(tabs[key]);
            }
            root.replaceChildren(controls,panel);
            go(initialSection,initialFilters);
        },
    };
})();
