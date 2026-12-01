/**
 * Election 2028 — UI Controller
 * Manages all screens, user interactions, map, and game flow
 */

window.GameUI = {
    currentScreen: 'title',
    selectedDemocrat: null,
    selectedRepublican: null,
    selectedVP: null,
    playerParty: null,
    selectedDifficulty: 'realistic',
    selectedMode: 'campaign',
    setupStep: 1,
    pendingActions: {},
    pendingEventChoices: {},
    // Point allocation system
    campaignPerks: { warChest: 0, groundSwell: 0, mediaDarling: 0, partyMachine: 0, digitalArmy: 0, teflonCandidate: 0 },
    totalPerkPoints: 8,
    weeklyEvents: [],
    selectedStates: [],
    activeTab: 'map',
    mobileActiveTab: 'map',
    isMobile: false,
    mapViewMode: 'map', // 'map' or 'list'
    // Event listener tracking (prevents memory leaks)
    _eventListeners: {},
    _initialized: false,
    selectedWorldNation: 'china',

    // ═══════════════════════════════════════════════
    // INITIALIZATION
    // ═══════════════════════════════════════════════
    init() {
        // Only initialize once - prevents duplicate event listeners
        if (this._initialized) return;
        this._initialized = true;

        this.checkMobile();
        this.loadCustomCandidates();
        this.showScreen('title');
        this.initTicker();

        // Create stored handlers to allow proper cleanup
        this._eventListeners.handleResize = () => {
            this.checkMobile();
            if (this.currentScreen === 'game') this.updateMobileNav();
        };
        this._eventListeners.handleOrientation = () => {
            setTimeout(() => {
                this.checkMobile();
                if (this.currentScreen === 'game') this.renderGameScreen();
            }, 150);
        };

        // Add listeners with proper handler references
        window.addEventListener('resize', this._eventListeners.handleResize);
        window.addEventListener('orientationchange', this._eventListeners.handleOrientation);
        this._eventListeners.handleStorage = event => {
            if (event.key !== null && event.key !== window.SaveStore.key) return;
            if (this.currentScreen === 'title') this.checkSavedGame();
        };
        window.addEventListener('storage', this._eventListeners.handleStorage);
    },

    // Clean event listeners on app teardown
    cleanup() {
        if (this._eventListeners.handleResize) {
            window.removeEventListener('resize', this._eventListeners.handleResize);
        }
        if (this._eventListeners.handleOrientation) {
            window.removeEventListener('orientationchange', this._eventListeners.handleOrientation);
        }
        if (this._eventListeners.handleStorage) window.removeEventListener('storage', this._eventListeners.handleStorage);
    },

    checkMobile() {
        this.isMobile = window.matchMedia('(max-width: 768px), (max-width: 960px) and (max-height: 540px) and (pointer: coarse)').matches;
        document.documentElement.classList.toggle('mobile-ui', this.isMobile);
        const nav = document.getElementById('mobile-nav');
        if (nav) {
            if (this.isMobile && this.currentScreen === 'game') {
                nav.classList.remove('hidden');
            } else {
                nav.classList.add('hidden');
            }
        }
        if (!this.isMobile) {
            document.getElementById('game-left-panel')?.classList.remove('mobile-visible');
            document.getElementById('game-center')?.classList.remove('mobile-hidden');
            document.getElementById('game-right-panel')?.classList.remove('mobile-visible');
        }
    },

    // ═══════════════════════════════════════════════
    // SAVE / LOAD
    // ═══════════════════════════════════════════════
    checkSavedGame() {
        const btn = document.getElementById('continue-btn');
        if (!btn) return;
        const status = window.SaveStore.inspect();
        btn.classList.toggle('hidden', !status.ok);
        const notice = document.getElementById('save-status');
        if (notice) {
            const showNotice = !status.ok && (status.unavailable || status.raw);
            notice.classList.toggle('hidden', !showNotice);
            notice.textContent = showNotice ? status.reason : '';
        }
        if (!status.ok) return;
        const saved = status.value;
        const period = saved.presidency && saved.flow?.screen !== 'game'
            ? `Term ${saved.presidency.term || 1}, Month ${saved.presidency.month || 1}` : `Week ${saved.week}`;
        btn.textContent = `${status.recovered ? 'RECOVER BACKUP' : 'CONTINUE'} (${period})`;
    },

    saveGame() {
        const result=window.SaveStore.save(true);
        this.showToast(result.ok?'Game saved!':result.reason,result.ok?'success':'error');
    },

    loadGame() {
        try {
            const loaded=window.SaveStore.load();
            if (!loaded.ok) { this.showToast(loaded.reason,'error'); return; }
            // Restore UI state from engine state
            const gs = window.GameEngine.state;
            this.playerParty = gs.playerParty;
            this.selectedDemocrat = gs.playerParty === 'democrat' ? gs.playerCandidate : gs.opponentCandidate;
            this.selectedRepublican = gs.playerParty === 'republican' ? gs.playerCandidate : gs.opponentCandidate;
            this.weeklyEvents=gs.flow?.weeklyEvents || [];
            this.pendingEventChoices=gs.flow?.pendingEventChoices || {};
            this._lastResults=gs.electionResult;
            if (loaded.recovered) this.showToast('Recovered the previous career checkpoint.', 'success');
            if (gs.primary?.lostNomination) { this.showPrimaryDefeat(); return; }
            if(gs.flow?.pendingWeek) {this.resumeProcessedWeek(gs.flow.pendingWeek);return;}
            if (gs.flow?.screen==='cabinet' || (gs.transition&&!gs.transition.complete)) {
                this.showScreen('election-night'); this.renderTransition(); return;
            }
            if (gs.flow?.screen==='debate' && gs.flow.debate) {
                this.debateCtx=gs.flow.debate; this.debateCtx.advanceTimer=null;
                this.showScreen('debate'); this.renderDebateStage();
                if (this.debateCtx.completed) this.showDebateResults();
                else if (this.debateCtx.answered) this.renderAnsweredDebateQuestion(); else this.renderDebateExchange();
                return;
            }
            if (gs.presidency && (!gs.isIncumbentRun || gs.presidency.over || ['presidency', 'situation'].includes(gs.flow?.screen))) {
                this.showScreen('presidency');
                this.renderPresidency();
                if (!gs.presidency.over && !gs.presidency.signature) this.showSignaturePicker();
                else if (!gs.presidency.over && gs.flow?.screen === 'situation') this.openSituationRoom();
                this.showToast(`Presidency resumed · ${window.Simulation.label(gs.presidency)}`, 'success');
                return;
            }
            if (gs.electionResult) { this.startElectionNight(); return; }
            this.showScreen('game');
            this.renderGameScreen();
            if(gs.interviews?.active) {
                this._interviewVenue=window.InterviewSystem.getVenues(gs.playerParty).find(v=>v.id===gs.interviews.active.venueId);
                this._interviewQ=gs.interviews.active.answers.length;
                if(this._interviewQ<gs.interviews.active.questions.length) this.renderInterviewQuestion();
                else this.finishInterview();
            } else if(gs.narrative?.pending) this.showNarrative(gs.narrative.pending);
            this.showToast(`Campaign resumed — ${window.GameEngine.getWeekLabel()}`, 'success');
        } catch(e) {
            this.showToast('Failed to load save', 'error');
        }
    },

    autoSave() {
        const result=window.SaveStore.save();
        if (!result.ok && window.GameEngine.state?.playerCandidate) this.showToast(result.reason,'error');
    },

    initTicker() {
        const ticker = document.getElementById('ticker-content');
        if (ticker) {
            ticker.innerHTML = window.EventSystem.BreakingNewsTicker.getTickerHTML();
        }
    },

    // ═══════════════════════════════════════════════
    // SCREEN MANAGEMENT
    // ═══════════════════════════════════════════════
    showScreen(screenId) {
        const changed = screenId !== this.currentScreen;
        document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
        const target = document.getElementById(`screen-${screenId}`);
        if (target) {
            target.classList.remove('hidden');
            this.currentScreen = screenId;
            if (changed) window.scrollTo({ top:0, behavior:'instant' });
            if (screenId === 'title') {
                this.checkSavedGame();
                this.renderTitleScreen();
            }
        }
        document.getElementById('breaking-news-ticker')?.classList.toggle('hidden',['title','select','presidency','situation'].includes(screenId));
        // Show/hide mobile nav
        const nav = document.getElementById('mobile-nav');
        if (nav) {
            if (this.isMobile && screenId === 'game') {
                nav.classList.remove('hidden');
            } else {
                nav.classList.add('hidden');
            }
        }
    },

    // ═══════════════════════════════════════════════
    // MOBILE NAVIGATION
    // ═══════════════════════════════════════════════
    switchMobileTab(tab, preserveContent = false) {
        if (!preserveContent && this.mobileActiveTab !== tab) window.scrollTo({ top:0, behavior:'instant' });
        this.mobileActiveTab = tab;
        this.updateMobileNav();

        const left = document.getElementById('game-left-panel');
        const center = document.getElementById('game-center');
        const right = document.getElementById('game-right-panel');

        // Reset visibility
        if (left) { left.classList.remove('mobile-visible'); }
        if (center) { center.classList.remove('mobile-hidden'); center.classList.add('mobile-hidden'); }
        if (right) { right.classList.remove('mobile-visible'); }

        switch (tab) {
            case 'map':
                if (center) center.classList.remove('mobile-hidden');
                if (!preserveContent) this.activeTab = 'map';
                if (!preserveContent) this.renderTabContent();
                break;
            case 'actions':
                if (left) left.classList.add('mobile-visible');
                break;
            case 'intel':
                if (right) right.classList.add('mobile-visible');
                break;
            case 'events':
                if (center) center.classList.remove('mobile-hidden');
                if (!preserveContent) this.activeTab = 'events';
                if (!preserveContent) this.renderTabContent();
                break;
        }
    },

    updateMobileNav() {
        document.querySelectorAll('.mobile-nav-btn').forEach(btn => {
            const active = btn.dataset.tab === this.mobileActiveTab;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', String(active));
            btn.setAttribute('aria-controls', {
                map:'game-center', events:'game-center', actions:'game-left-panel', intel:'game-right-panel'
            }[btn.dataset.tab]);
        });
        // Show event count badge
        const evtBtn = document.querySelector('.mobile-nav-btn[data-tab="events"]');
        if (evtBtn && this.weeklyEvents.length > 0) {
            evtBtn.querySelector('.mobile-nav-label').textContent = `Events (${this.weeklyEvents.length})`;
        } else if (evtBtn) {
            evtBtn.querySelector('.mobile-nav-label').textContent = 'Events';
        }
    },

    // ═══════════════════════════════════════════════
    // TITLE SCREEN
    // ═══════════════════════════════════════════════
    renderTitleScreen() {
        document.getElementById('rematch-btn')?.classList.toggle('hidden', !this.readStoredMatchup());
    },

    readStoredMatchup() {
        let raw;
        try { raw = JSON.parse(localStorage.getItem('election2028_matchup')); } catch { return null; }
        if (!raw || !['democrat', 'republican'].includes(raw.playerParty)) return null;
        const idOf = value => typeof value === 'string' ? value : value?.id;
        const data = window.CandidateData;
        const legends = window.LegendData;
        const pick = (key, party, id) => [...data[key], ...legends[key], ...(data.custom || [])]
            .find(candidate => candidate.party === party && candidate.id === idOf(id));
        const selectedDemocrat = pick('democrats', 'Democrat', raw.selectedDemocrat);
        const selectedRepublican = pick('republicans', 'Republican', raw.selectedRepublican);
        if (!selectedDemocrat || !selectedRepublican || window.People.key(selectedDemocrat) === window.People.key(selectedRepublican)) return null;
        const player = raw.playerParty === 'democrat' ? selectedDemocrat : selectedRepublican;
        const vp = window.VPData.getOptionsForCandidate(player);
        const selectedVP = [...vp.curated, ...vp.wildcard].find(person => person.id === idOf(raw.selectedVP)) || null;
        const campaignPerks = {};
        let remaining = this.totalPerkPoints;
        for (const key of ['warChest', 'groundSwell', 'mediaDarling', 'partyMachine', 'digitalArmy', 'teflonCandidate']) {
            const requested = raw.campaignPerks?.[key];
            campaignPerks[key] = Number.isInteger(requested) ? Math.max(0, Math.min(3, remaining, requested)) : 0;
            remaining -= campaignPerks[key];
        }
        const platform = window.GameEngine.seedPlatform(player);
        for (const { key } of window.GameConstants.ISSUES) {
            const stance = raw.setupPlatform?.[key];
            if (Number.isInteger(stance) && stance >= -2 && stance <= 2) platform[key] = stance;
        }
        return {
            selectedDemocrat, selectedRepublican, selectedVP, playerParty: raw.playerParty, campaignPerks,
            setupPlatform: platform,
            selectedDifficulty: ['arcade', 'realistic', 'chaos', 'iron'].includes(raw.selectedDifficulty) ? raw.selectedDifficulty : 'realistic'
        };
    },

    quickMatch(rematch=false) {
        const saved = rematch ? this.readStoredMatchup() : null;
        this.startNewGame();
        if(saved) Object.assign(this,saved);
        else {
            this.playerParty=Math.random()<.5?'democrat':'republican';
            this.selectedDemocrat=window.CandidateData.democrats[Math.floor(Math.random()*window.CandidateData.democrats.length)];
            this.selectedRepublican=window.CandidateData.republicans[Math.floor(Math.random()*window.CandidateData.republicans.length)];
            this.selectedDifficulty='arcade';
            this.campaignPerks={warChest:2,groundSwell:2,mediaDarling:1,partyMachine:2,digitalArmy:1,teflonCandidate:0};
            this.selectedVP=window.VPData.chooseRunningMate(this.getPlayerCandidateSelection(), Math.random());
        }
        this.setupStep=8;this.renderSetupStep();
        this.showToast('Matchup ready. Review the platform or go back to change the ticket.','info');
    },

    startNewGame() {
        this.setupStep = 2;
        this.rosterTab = 'modern';
        this.rosterQuery = '';
        this.comparisonIds = [];
        this.selectedDemocrat = null;
        this.selectedRepublican = null;
        this.selectedVP = null;
        this.playerParty = null;
        this.selectedDifficulty = 'realistic';
        this.selectedMode = 'campaign';
        this.campaignPerks = { warChest: 0, groundSwell: 0, mediaDarling: 0, partyMachine: 0, digitalArmy: 0, teflonCandidate: 0 };
        this.setupPlatform = null;
        this.scenarioSeed='';this._pendingWeek=null;this.weeklyEvents=[];this.pendingEventChoices={};this.debateCtx=null;
        this.showScreen('select');
        this.renderSetupStep();
    },

    // ═══════════════════════════════════════════════
    // SETUP FLOW
    // ═══════════════════════════════════════════════
    renderSetupStep() {
        const content = document.getElementById('setup-content');
        const title = document.getElementById('setup-title');
        const subtitle = document.getElementById('setup-subtitle');
        const progress = document.getElementById('setup-progress');
        const backBtn = document.getElementById('setup-back-btn');
        const nextBtn = document.getElementById('setup-next-btn');
        const focusKey = content.contains(document.activeElement) ? document.activeElement.dataset.setupFocus : null;
        let stageContent = '';

        backBtn.style.visibility = 'visible';
        backBtn.textContent = this.setupStep === 2 ? 'MAIN MENU' : 'BACK';
        nextBtn.textContent = 'NEXT';

        if (progress) {
            progress.innerHTML = this.renderSetupProgress();
        }

        switch (this.setupStep) {
            case 2: // Party Selection
                title.textContent = 'Choose Your Party';
                subtitle.textContent = 'Lock in the coalition you want to build.';
                stageContent = `
                    <div class="mode-cards" style="max-width:500px;margin:0 auto;">
                        <button type="button" data-setup-focus="party-democrat" aria-pressed="${this.playerParty === 'democrat'}" class="mode-card ${this.playerParty === 'democrat' ? 'selected' : ''}" onclick="GameUI.selectParty('democrat')">
                            <strong class="text-dem">🔵 Democrat</strong>
                        </button>
                        <button type="button" data-setup-focus="party-republican" aria-pressed="${this.playerParty === 'republican'}" class="mode-card ${this.playerParty === 'republican' ? 'selected' : ''}" onclick="GameUI.selectParty('republican')">
                            <strong class="text-rep">🔴 Republican</strong>
                        </button>
                    </div>`;
                break;

            case 3: { // Candidate Selection
                title.textContent = `Choose Your ${this.playerParty === 'democrat' ? 'Democratic' : 'Republican'} Candidate`;
                subtitle.textContent = 'Search the roster or compare two candidates.';
                const selected = this.playerParty === 'democrat' ? this.selectedDemocrat : this.selectedRepublican;
                stageContent = this.renderRosterStage(this.playerParty, selected, false);
                break;
            }

            case 4: { // Opponent Selection
                title.textContent = `Choose Your ${this.playerParty === 'democrat' ? 'Republican' : 'Democratic'} Opponent`;
                subtitle.textContent = 'Choose your general-election opponent.';
                const oppParty = this.playerParty === 'democrat' ? 'republican' : 'democrat';
                const oppSelected = this.playerParty === 'democrat' ? this.selectedRepublican : this.selectedDemocrat;
                stageContent = `<div class="setup-presets"><button type="button" class="btn btn-sm" data-setup-focus="auto-opponent" onclick="GameUI.pickSetupOpponent()">Recommend opponent</button></div>${this.renderRosterStage(oppParty, oppSelected, true)}`;
                break;
            }

            case 5: // VP Selection
                title.textContent = 'Build Your Ticket';
                subtitle.textContent = 'Choose the running mate who bends the map in your favor.';
                const nominee = this.getPlayerCandidateSelection();
                const vpOptions = window.VPData.getOptionsForCandidate(nominee);
                stageContent = `
                    <div class="ticket-builder">
                        ${this.renderTicketPreview(nominee, this.selectedVP)}
                        <div class="vp-section-header">
                            <div>
                                <h3>Curated Shortlist</h3>
                                <p class="text-muted">${vpOptions.curated.length} vetted choices built for ${nominee.name.split(' ')[0]}'s campaign.</p>
                            </div>
                            <button type="button" class="btn btn-sm" data-setup-focus="auto-vp" onclick="GameUI.pickSetupRunningMate()">Recommend running mate</button>
                        </div>
                        <label class="roster-filter">Find a running mate <input class="roster-search" type="search" placeholder="Name, state, or trait" oninput="GameUI.filterRoster(this.value)"></label>
                        <div class="candidate-grid vp-grid">
                            ${vpOptions.curated.map((option) => this.renderVPCard(option, this.selectedVP)).join('')}
                        </div>
                        <div class="vp-section-header vp-section-header-secondary">
                            <div>
                                <h3>Wildcard Bench</h3>
                                <p class="text-muted">The people you did not pick at the top of the ticket are still available here.</p>
                            </div>
                        </div>
                        <div class="candidate-grid vp-grid">
                            ${vpOptions.wildcard.map((option) => this.renderVPCard(option, this.selectedVP)).join('')}
                        </div>
                    </div>`;
                break;

            case 6: // Difficulty
                title.textContent = 'Choose Difficulty';
                subtitle.textContent = 'Decide how punishing the campaign environment will be.';
                stageContent = `
                    <div class="difficulty-options">
                        ${[
                            ['arcade','🎮 Arcade','More campaign cash and a forgiving opponent.'],
                            ['realistic','📰 Realistic','Competitive opponents and tighter campaign budgets.'],
                            ['chaos','🌪️ Chaos','More events, stronger scandals, and a volatile race.'],
                            ['iron','⛓️ Iron Campaign','One automatic checkpoint and a more punishing campaign.'],
                        ].map(([id,label,description]) => `
                            <button type="button" data-setup-focus="difficulty-${id}" aria-pressed="${this.selectedDifficulty === id}" class="difficulty-card ${this.selectedDifficulty === id ? 'selected' : ''}" onclick="GameUI.selectDifficulty('${id}')">
                                <strong>${label}</strong><span>${description}</span>
                            </button>`).join('')}
                    </div><label class="seed-control">Optional scenario seed <input type="number" min="1" max="4294967295" id="scenario-seed" value="${Number(this.scenarioSeed)||''}" oninput="GameUI.scenarioSeed=this.value" placeholder="Random world"></label>`;
                break;

            case 7: // Campaign Perks (point allocation)
                title.textContent = 'Campaign Advantages';
                subtitle.textContent = 'Allocate early advantages before the first week begins.';
                nextBtn.textContent = 'NEXT';
                const perks = this.campaignPerks;
                const usedPoints = Object.values(perks).reduce((a, b) => a + b, 0);
                const remaining = this.totalPerkPoints - usedPoints;

                const perkData = [
                    { key: 'warChest', icon: '💵', name: 'War Chest', flavor: 'Big donors lined up early', desc: '+$1.5M starting cash per point', val: perks.warChest },
                    { key: 'groundSwell', icon: '📈', name: 'Ground Swell', flavor: 'A viral moment sparked a movement', desc: '+5 enthusiasm & +3 turnout per point', val: perks.groundSwell },
                    { key: 'mediaDarling', icon: '📺', name: 'Media Darling', flavor: "The press can't stop covering you", desc: '+8 media score per point', val: perks.mediaDarling },
                    { key: 'partyMachine', icon: '🏛️', name: 'Party Machine', flavor: 'The establishment is behind you', desc: '+5 ground game & +5 surrogates per point', val: perks.partyMachine },
                    { key: 'digitalArmy', icon: '📱', name: 'Digital Army', flavor: 'Your memes are winning the internet', desc: '+8 online influence per point', val: perks.digitalArmy },
                    { key: 'teflonCandidate', icon: '🛡️', name: 'Teflon Candidate', flavor: 'Opposition research came up empty', desc: '-10 scandal vulnerability per point', val: perks.teflonCandidate },
                ];

                stageContent = `
                    <div class="perk-allocation">
                        <div class="perk-points-header">
                            <div class="perk-points-remaining" aria-live="polite">
                                <span class="perk-points-num">${remaining}</span>
                                <span class="perk-points-label">Points Remaining</span>
                            </div>
                            <div class="perk-points-dots">
                                ${Array(this.totalPerkPoints).fill(0).map((_, i) => `<div class="perk-dot ${i < usedPoints ? 'used' : 'available'}"></div>`).join('')}
                            </div>
                        </div>
                        <div class="setup-presets" aria-label="Advantage presets">
                            <button type="button" class="btn btn-sm" data-setup-focus="perk-balanced" onclick="GameUI.applyAdvantagePreset('balanced')">Balanced</button>
                            <button type="button" class="btn btn-sm" data-setup-focus="perk-field" onclick="GameUI.applyAdvantagePreset('field')">Field first</button>
                            <button type="button" class="btn btn-sm" data-setup-focus="perk-media" onclick="GameUI.applyAdvantagePreset('media')">Media first</button>
                        </div>
                        <div class="perk-grid">
                            ${perkData.map(p => `
                                <div class="perk-card ${p.val > 0 ? 'perk-active' : ''}">
                                    <div class="perk-card-top">
                                        <div class="perk-icon">${p.icon}</div>
                                        <div class="perk-info">
                                            <div class="perk-name">${p.name}</div>
                                            <div class="perk-flavor">"${p.flavor}"</div>
                                        </div>
                                    </div>
                                    <div class="perk-desc">${p.desc}</div>
                                    <div class="perk-controls">
                                        <button class="perk-btn" data-setup-focus="perk-${p.key}-minus" aria-label="Decrease ${p.name}" onclick="GameUI.adjustPerk('${p.key}', -1)" ${p.val <= 0 ? 'disabled' : ''}>−</button>
                                        <div class="perk-pips">
                                            ${[1,2,3].map(i => `<div class="perk-pip ${i <= p.val ? 'filled' : ''}"></div>`).join('')}
                                        </div>
                                        <button class="perk-btn" data-setup-focus="perk-${p.key}-plus" aria-label="Increase ${p.name}" onclick="GameUI.adjustPerk('${p.key}', 1)" ${p.val >= 3 || remaining <= 0 ? 'disabled' : ''}>+</button>
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    </div>`;
                break;

            case 8: { // Policy Platform
                title.textContent = 'Set Your Platform';
                subtitle.textContent = 'Where do you stand? States that share your priorities will drift your way.';
                nextBtn.textContent = 'START CAMPAIGN';
                const platNominee = this.getPlayerCandidateSelection();
                if (!this.setupPlatform) this.setupPlatform = window.GameEngine.seedPlatform(platNominee);
                stageContent = `
                    <div class="platform-grid">
                        ${window.GameConstants.ISSUES.map(issue => this.renderPlatformRow(issue, this.setupPlatform[issue.key], 'GameUI.setSetupStance')).join('')}
                    </div>`;
                break;
            }
        }

        content.innerHTML = `
            <div class="setup-stage-card">
                ${stageContent}
            </div>`;
        const roster = content.querySelector('#roster-search');
        if (roster && this.rosterQuery) {
            roster.value = this.rosterQuery;
            this.filterRoster(this.rosterQuery);
        }
        if (focusKey) {
            const same = [...content.querySelectorAll('[data-setup-focus]')].find(el => el.dataset.setupFocus === focusKey && !el.disabled);
            (same || nextBtn).focus({ preventScroll:true });
        }
    },

    renderPlatformRow(issue, stance, handler) {
        const stops = [-2, -1, 0, 1, 2];
        return `
            <div class="platform-row">
                <div class="platform-row-head">
                    <span class="platform-issue-label">${issue.label}</span>
                </div>
                <div class="platform-poles">
                    <span>${issue.left}</span>
                    <span>${issue.right}</span>
                </div>
                <div class="platform-stops">
                    ${stops.map(v => `
                        <button data-setup-focus="platform-${issue.key}-${v}" aria-label="${issue.label}: ${v===0?'centrist':Math.abs(v)+' steps toward '+(v<0?issue.left:issue.right)}" aria-pressed="${stance===v}" class="platform-stop ${stance === v ? 'selected' : ''}" onclick="${handler}('${issue.key}', ${v})">
                            ${v === 0 ? '◈' : ''}
                        </button>`).join('')}
                </div>
            </div>`;
    },

    setSetupStance(issueKey, value) {
        if (!this.setupPlatform) return;
        this.setupPlatform[issueKey] = value;
        this.renderSetupStep();
    },

    getSetupFlowSteps() {
        return [
            { id: 2, label: 'Party', icon: '🏳️' },
            { id: 3, label: 'Nominee', icon: '🧑' },
            { id: 4, label: 'Opponent', icon: '🛡️' },
            { id: 5, label: 'VP', icon: '⭐' },
            { id: 6, label: 'Difficulty', icon: '⚙️' },
            { id: 7, label: 'Perks', icon: '🚀' },
            { id: 8, label: 'Platform', icon: '🧭' },
        ];
    },

    renderSetupProgress() {
        const steps = this.getSetupFlowSteps();
        const current = steps.findIndex(step => step.id === this.setupStep);
        const completion = (Math.max(0,current) / (steps.length - 1)) * 100;

        return `
            <nav class="setup-progress-shell" aria-label="Campaign setup progress">
                <div class="setup-step-count" aria-live="polite">Step ${current + 1} of ${steps.length}</div>
                <div class="setup-progress-line" aria-hidden="true">
                    <div class="setup-progress-line-fill" style="width:${completion}%"></div>
                </div>
                <div class="setup-progress-steps">
                    ${steps.map(step => {
                        const isComplete = step.id < this.setupStep;
                        const isCurrent = step.id === this.setupStep;
                        return `
                            <button type="button" class="setup-progress-step ${isCurrent ? 'current' : ''} ${isComplete ? 'complete' : ''}" aria-label="${step.label}" ${isCurrent ? 'aria-current="step"' : ''} ${!isComplete ? 'disabled' : ''} onclick="GameUI.jumpToSetupStep(${step.id})">
                                <span class="setup-progress-node" aria-hidden="true">${step.icon}</span>
                                <span class="setup-progress-label">${step.label}</span>
                            </button>`;
                    }).join('')}
                </div>
            </nav>`;
    },

    jumpToSetupStep(step) {
        if (!this.getSetupFlowSteps().some(section => section.id === step)) return;
        this.setupStep = step;
        this.rosterQuery = '';
        this.renderSetupStep();
        window.scrollTo({ top:0, behavior:'instant' });
        const title = document.getElementById('setup-title');
        title.tabIndex = -1;
        title.focus({ preventScroll:true });
    },

    pickSetupOpponent() {
        const party = this.playerParty === 'democrat' ? 'republicans' : 'democrats';
        const candidate = window.CandidateData[party][0];
        if (!candidate) return;
        this.rosterTab = 'modern';
        this.rosterQuery = '';
        this.selectCandidate(candidate.id, true);
        this.showToast(`${candidate.name} selected as opponent.`, 'info');
    },

    pickSetupRunningMate() {
        const nominee = this.getPlayerCandidateSelection();
        if (!nominee) return;
        const option = window.VPData.chooseRunningMate(nominee, 0);
        if (option) this.selectVPOption(option.id);
    },

    applyAdvantagePreset(name) {
        const presets = {
            balanced: { warChest:2, groundSwell:2, mediaDarling:1, partyMachine:2, digitalArmy:1, teflonCandidate:0 },
            field: { warChest:1, groundSwell:3, mediaDarling:0, partyMachine:3, digitalArmy:0, teflonCandidate:1 },
            media: { warChest:2, groundSwell:0, mediaDarling:3, partyMachine:0, digitalArmy:2, teflonCandidate:1 },
        };
        if (!Object.hasOwn(presets,name)) return;
        this.campaignPerks = { ...presets[name] };
        this.renderSetupStep();
    },
    getPlayerCandidateSelection() {
        return this.playerParty === 'democrat' ? this.selectedDemocrat : this.selectedRepublican;
    },
    getOpponentCandidateSelection() {
        return this.playerParty === 'democrat' ? this.selectedRepublican : this.selectedDemocrat;
    },
    selectParty(party) {
        if (this.playerParty !== party) {
            this.setupPlatform = null;
            this.selectedVP = null;
        }
        this.playerParty = party;
        this.renderSetupStep();
    },
    selectDifficulty(diff) {
        this.selectedDifficulty = diff;
        this.renderSetupStep();
    },

    renderTicketPreview(nominee, vp) {
        return `
            <div class="ticket-preview ${nominee.party === 'Democrat' ? 'ticket-preview-dem' : 'ticket-preview-rep'}">
                <div>
                    <div class="ticket-preview-label">Top Of Ticket</div>
                    <div class="ticket-preview-name">${nominee.name}</div>
                    <div class="ticket-preview-meta">${nominee.title} • ${nominee.homeState}</div>
                </div>
                <div class="ticket-preview-divider">+</div>
                <div>
                    <div class="ticket-preview-label">Running Mate</div>
                    <div class="ticket-preview-name">${vp ? vp.name : 'Select a VP'}</div>
                    <div class="ticket-preview-meta">${vp ? `${vp.title} • ${vp.homeState}` : 'Choose from the shortlist or wildcard bench.'}</div>
                </div>
            </div>`;
    },

    formatVPEffects(effects) {
        const labels = {
            approval: 'Approval',
            enthusiasm: 'Enthusiasm',
            baseTurnout: 'Turnout',
            persuadableSupport: 'Persuadables',
            mediaScore: 'Media',
            scandalVulnerability: 'Scandal Risk',
            debateSkill: 'Debate',
            groundGame: 'Ground Game',
            donorConfidence: 'Donors',
            onlineInfluence: 'Digital',
            surrogateStrength: 'Surrogates',
        };
        return Object.entries(effects || {}).map(([key, value]) => {
            const sign = value > 0 ? '+' : '';
            return `${sign}${value} ${labels[key] || key}`;
        }).join(' • ');
    },

    renderVPCard(option, selectedVP) {
        const isSelected = selectedVP && selectedVP.id === option.id;
        const partyClass = this.playerParty === 'democrat' ? 'selected-dem' : 'selected-rep';
        const tag = option.source === 'wildcard' ? (option.wildcardLabel || 'WILDCARD') : 'SHORTLIST';
        const swingTargets = (option.regionalTargets || []).length ? option.regionalTargets.join(', ') : 'National validator';
        return `
            <div role="button" tabindex="0" data-setup-focus="vp-${option.id}" aria-pressed="${!!isSelected}" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();GameUI.selectVPOption('${option.id}')}" class="candidate-card vp-card ${isSelected ? `selected ${partyClass}` : ''}" onclick="GameUI.selectVPOption('${option.id}')">
                <div class="wildcard-badge">${tag}</div>
                <div class="candidate-portrait">${window.Portraits.html(option)}</div>
                <div class="candidate-name">${option.name}</div>
                <div class="candidate-title">${option.title} | ${option.homeState}</div>
                <div class="vp-card-copy">${option.description}</div>
                <div class="vp-card-effects">${this.formatVPEffects(option.effects)}</div>
                <div class="vp-card-targets">Map focus: ${swingTargets}</div>
            </div>`;
    },

    selectVPOption(optionId) {
        const nominee = this.getPlayerCandidateSelection();
        if (!nominee) return;
        const options = window.VPData.getOptionsForCandidate(nominee);
        const selected = [...options.curated, ...options.wildcard].find((option) => option.id === optionId);
        if (!selected) return;
        this.selectedVP = selected;
        this.renderSetupStep();
    },

    adjustPerk(key, delta) {
        const current = this.campaignPerks[key] || 0;
        const newVal = current + delta;
        if (newVal < 0 || newVal > 3) return;
        const usedPoints = Object.values(this.campaignPerks).reduce((a, b) => a + b, 0);
        if (delta > 0 && usedPoints >= this.totalPerkPoints) return;
        this.campaignPerks[key] = newVal;
        this.renderSetupStep();
    },

    renderCandidateCard(candidate, selected, isOpponent) {
        candidate = window.CandidateData.completeProfile(candidate);
        const isSelected = selected && selected.id === candidate.id;
        const partyClass = candidate.party === 'Democrat' ? 'selected-dem' : 'selected-rep';
        const barClass = candidate.party === 'Democrat' ? 'dem' : 'rep';
        return `
            <div class="candidate-card ${isSelected ? 'selected ' + partyClass : ''}">
                ${candidate.isWildcard ? '<div class="wildcard-badge">WILDCARD</div>' : ''}
                <div class="candidate-portrait">${window.Portraits.html(candidate)}</div>
                <div class="candidate-name">${candidate.name}</div>
                <div class="candidate-title">${candidate.title} | Age ${candidate.age}</div>
                <div style="margin:8px 0;">
                    ${this.createStatBar('Charisma', candidate.charisma, barClass)}
                    ${this.createStatBar('Debate', candidate.debate, barClass)}
                    ${this.createStatBar('Fundraising', candidate.fundraising, barClass)}
                </div>
                <p class="candidate-hook">${window.CandidateHooks.describe(candidate)}</p>
                <button type="button" class="btn btn-sm btn-primary" data-setup-focus="candidate-${candidate.id}" aria-label="Select ${candidate.name}" aria-pressed="${!!isSelected}" onclick="GameUI.selectCandidate('${candidate.id}', ${!!isOpponent})">${isSelected?'SELECTED':'SELECT'}</button>
                <button class="btn btn-sm" onclick="GameUI.compareCandidate('${candidate.id}')">COMPARE / DETAILS</button>
                <div class="candidate-slogan">"${candidate.slogan}"</div>
            </div>`;
    },

    createStatBar(label, value, colorClass) {
        return `<div class="stat-bar-container">
            <span class="stat-bar-label">${label}</span>
            <div class="stat-bar"><div class="stat-bar-fill ${colorClass || ''}" style="width:${value}%"></div></div>
            <span class="stat-bar-value">${value}</span>
        </div>`;
    },

    rosterTab: 'modern',

    compareCandidate(id) {
        this.comparisonIds=[...(this.comparisonIds || []).filter(x=>x!==id),id].slice(-2);
        const pool=[...window.CandidateData.democrats,...window.CandidateData.republicans,...(window.LegendData?.democrats||[]),...(window.LegendData?.republicans||[]),...(window.CandidateData.custom||[])];
        const selected=this.comparisonIds.map(key=>pool.find(c=>c.id===key)).filter(Boolean).map(c=>window.CandidateData.completeProfile(c));
        this.showModal('CANDIDATE COMPARISON',`<p>Select Compare on another candidate to see two side by side. Ratings are game abstractions.</p><div class="candidate-comparison">${selected.map(c=>`<section><h3>${c.name}</h3>${window.Portraits.html(c)}${[['Charisma','charisma'],['Debate','debate'],['Fundraising','fundraising'],['Discipline','discipline'],['Media','mediaHandling'],['Base enthusiasm','baseEnthusiasm'],['Crossover appeal','crossoverAppeal'],['Scandal resistance','scandalResistance']].map(([label,key])=>this.createStatBar(label,c[key],'green')).join('')}</section>`).join('')}</div>`);
    },

    filterRoster(value) {
        this.rosterQuery = value;
        const query=value.trim().toLowerCase();
        const cards = [...document.querySelectorAll('#setup-content .candidate-grid .candidate-card:not(.create-candidate-card)')];
        cards.forEach(card => { card.hidden = !card.textContent.toLowerCase().includes(query); });
        const message = document.getElementById('roster-search-status');
        if (message) {
            const matches = cards.filter(card => !card.hidden).length;
            message.textContent = !query ? '' : matches ? `${matches} found.` : 'No matches. Try a different name or state.';
        }
    },

    // ═══════════════════════════════════════════════
    // CREATE-A-CANDIDATE
    // ═══════════════════════════════════════════════
    BUILDER_SKINS: [0xf0d0b0, 0xe6bd97, 0xddab7e, 0xc98e63, 0x9c6b45, 0x6b4526],
    BUILDER_HAIR_COLORS: [0x1c1712, 0x3a2a20, 0x6b4a2c, 0x9a4a2a, 0xb5b8bd, 0xd9dade],
    BUILDER_STYLES: ['short', 'side', 'slick', 'coif', 'long', 'bob', 'bald'],
    BUILDER_BEARDS: [null, 'short', 'full', 'goatee', 'mustache'],
    BUILDER_EMOJIS: ['🦅', '🌟', '🔥', '🌊', '⚡', '🌄', '🗽', '🛡️', '🎯', '🌾', '🏔️', '🚜', '🧢', '📣', '🕊️', '🦬', '🌵', '⚓', '🛠️', '🎖️', '🏈', '🎸', '☕', '🌻'],
    BUILDER_STATS: [
        { key: 'charisma', label: 'Charisma' },
        { key: 'debate', label: 'Debate' },
        { key: 'mediaHandling', label: 'Media Handling' },
        { key: 'scandalResistance', label: 'Scandal Resistance' },
        { key: 'viralPotential', label: 'Viral Potential' },
        { key: 'donorTrust', label: 'Donor Trust' },
    ],
    BUILDER_POINTS: 30,

    loadCustomCandidates() {
        try {
            const profiles = JSON.parse(localStorage.getItem('election2028_custom_candidates') || '[]');
            window.CandidateData.custom = Array.isArray(profiles)
                ? profiles.map(profile => window.CandidateData.customProfile(profile)).filter(Boolean) : [];
        } catch (e) {
            window.CandidateData.custom = [];
        }
    },

    saveCustomCandidatesToStorage() {
        try {
            localStorage.setItem('election2028_custom_candidates', JSON.stringify(window.CandidateData.custom || []));
        } catch (e) { /* storage full — keep in memory */ }
    },

    showCandidateBuilder() {
        const party = this.playerParty === 'democrat' ? 'Democrat' : 'Republican';
        this.builderState = {
            name: '', title: 'Governor', homeState: 'Pennsylvania', party,
            portraitEmoji: this.BUILDER_EMOJIS[0],
            appearance: { skin: this.BUILDER_SKINS[1], hair: this.BUILDER_HAIR_COLORS[1], style: 'short', beard: null, glasses: false, female: false, height: 1.02 },
            stats: { charisma: 0, debate: 0, mediaHandling: 0, scandalResistance: 0, viralPotential: 0, donorTrust: 0 },
            elasticity: 50,
        };
        this.renderCandidateBuilder();
    },

    renderCandidateBuilder() {
        const b = this.builderState;
        const used = Object.values(b.stats).reduce((a, v) => a + v, 0);
        const remaining = this.BUILDER_POINTS - used;
        const swatches = (list, current, handler) => list.map(v =>
            `<button class="builder-swatch ${current === v ? 'selected' : ''}" aria-label="${handler.includes('skin')?'Skin':'Hair'} color ${list.indexOf(v)+1}" aria-pressed="${current===v}" style="background:#${v.toString(16).padStart(6, '0')};" onclick="${handler}(${v})"></button>`).join('');

        const html = `
            <div class="builder-layout">
                <div class="builder-preview-col">
                    <div id="builder-preview" class="builder-preview"></div>
                    <div class="builder-preview-note">Live 2D preview</div>
                </div>
                <div class="builder-form-col">
                    <div class="builder-row">
                        <input id="builder-name" class="builder-input" aria-label="Candidate name" placeholder="Candidate name" value="${this.escapeHtml(b.name)}" oninput="GameUI.builderState.name = this.value" maxlength="30">
                        <input id="builder-title" class="builder-input" aria-label="Candidate title" placeholder="Title" value="${this.escapeHtml(b.title)}" oninput="GameUI.builderState.title = this.value" maxlength="40">
                    </div>
                    <div class="builder-row">
                        <select class="builder-input" aria-label="Candidate home state" onchange="GameUI.builderState.homeState = this.value">
                            ${window.StateData.map(s => `<option ${b.homeState === s.name ? 'selected' : ''}>${s.name}</option>`).join('')}
                        </select>
                        <div class="builder-emoji-current" title="Campaign emblem">${b.portraitEmoji}</div>
                    </div>
                    <div class="builder-emoji-grid">
                        ${this.BUILDER_EMOJIS.map(e => `<button class="builder-emoji ${b.portraitEmoji === e ? 'selected' : ''}" onclick="GameUI.setBuilder('portraitEmoji', '${e}')">${e}</button>`).join('')}
                    </div>
                    <div class="builder-section-label">APPEARANCE</div>
                    <div class="builder-row"><span class="builder-mini-label">Skin</span>${swatches(this.BUILDER_SKINS, b.appearance.skin, 'GameUI.setBuilderLook(\'skin\',')}</div>
                    <div class="builder-row"><span class="builder-mini-label">Hair</span>${swatches(this.BUILDER_HAIR_COLORS, b.appearance.hair, 'GameUI.setBuilderLook(\'hair\',')}</div>
                    <div class="builder-row">
                        <span class="builder-mini-label">Style</span>
                        ${this.BUILDER_STYLES.map(s => `<button class="builder-chip ${b.appearance.style === s ? 'selected' : ''}" onclick="GameUI.setBuilderLook('style', '${s}')">${s}</button>`).join('')}
                    </div>
                    <div class="builder-row">
                        <span class="builder-mini-label">Face</span>
                        ${this.BUILDER_BEARDS.map(v => `<button class="builder-chip ${b.appearance.beard === v ? 'selected' : ''}" onclick="GameUI.setBuilderLook('beard', ${v === null ? 'null' : `'${v}'`})">${v || 'clean'}</button>`).join('')}
                        <button class="builder-chip ${b.appearance.glasses ? 'selected' : ''}" onclick="GameUI.setBuilderLook('glasses', ${!b.appearance.glasses})">👓 glasses</button>
                        <button class="builder-chip ${b.appearance.female ? 'selected' : ''}" onclick="GameUI.setBuilderLook('female', ${!b.appearance.female})">slim build</button>
                    </div>
                    <div class="builder-section-label">STATS — <span class="${remaining < 0 ? 'text-red' : ''}">${remaining} points left</span> (base 40 each)</div>
                    ${this.BUILDER_STATS.map(st => `
                        <div class="builder-stat-row">
                            <span class="builder-mini-label">${st.label}</span>
                            <button class="perk-btn" aria-label="Decrease ${st.label}" onclick="GameUI.adjustBuilderStat('${st.key}', -5)" ${b.stats[st.key] <= 0 ? 'disabled' : ''}>−</button>
                            <div class="builder-pips">${[5, 10, 15, 20, 25].map(v => `<div class="perk-pip ${b.stats[st.key] >= v ? 'filled' : ''}"></div>`).join('')}</div>
                            <button class="perk-btn" aria-label="Increase ${st.label}" onclick="GameUI.adjustBuilderStat('${st.key}', 5)" ${b.stats[st.key] >= 25 || remaining < 5 ? 'disabled' : ''}>+</button>
                            <span class="builder-stat-val">${40 + b.stats[st.key]}</span>
                        </div>`).join('')}
                    <div class="builder-row">
                        <span class="builder-mini-label">Ideology</span>
                        <input type="range" min="20" max="85" value="${b.elasticity}" style="flex:1;" oninput="GameUI.builderState.elasticity = +this.value">
                        <span class="text-muted" style="font-size:0.7rem;">firebrand ↔ moderate</span>
                    </div>
                    <div class="btn-group" style="margin-top:12px;">
                        <button class="btn btn-primary" onclick="GameUI.saveCustomCandidate()">SAVE CANDIDATE</button>
                        <button class="btn" onclick="GameUI.closeModal()">CANCEL</button>
                    </div>
                </div>
            </div>`;
        this.showModal(`Create a ${b.party} Candidate`, html);
        this.startBuilderPreview();
    },

    setBuilder(key, value) {
        this.builderState[key] = value;
        this.renderCandidateBuilder();
    },

    setBuilderLook(key, value) {
        this.builderState.appearance[key] = value;
        this.renderCandidateBuilder();
    },

    adjustBuilderStat(key, delta) {
        const b = this.builderState;
        const used = Object.values(b.stats).reduce((a, v) => a + v, 0);
        const next = Math.max(0, Math.min(25, b.stats[key] + delta));
        if (delta > 0 && used + (next - b.stats[key]) > this.BUILDER_POINTS) return;
        b.stats[key] = next;
        this.renderCandidateBuilder();
    },

    startBuilderPreview() {
        this.stopBuilderPreview();
        const mount = document.getElementById('builder-preview');
        if (!mount) return;
        const color = this.builderState.party === 'Democrat' ? '#2166d4' : '#d42121';
        const preview = document.createElement('div');
        preview.className = 'builder-preview-2d';
        preview.style.setProperty('--builder-color', color);
        const emoji = document.createElement('div');
        emoji.textContent = this.builderState.portraitEmoji;
        const name = document.createElement('strong');
        name.textContent = this.builderState.name || 'YOUR CANDIDATE';
        preview.append(emoji, name);
        mount.replaceChildren(preview);
    },

    stopBuilderPreview() {
        this._builderPreview = null;
    },

    saveCustomCandidate() {
        const b = this.builderState;
        if (!b.name || b.name.trim().length < 2) {
            this.showToast('Give your candidate a name first.', 'warning');
            return;
        }
        const s = b.stats;
        const lowRes = 40 + s.scandalResistance < 55;
        const cand = {
            id: 'custom_' + Date.now(),
            name: b.name.trim(),
            party: b.party,
            title: (b.title || 'Candidate').trim(),
            age: 52,
            homeState: b.homeState,
            portraitEmoji: b.portraitEmoji,
            color: b.party === 'Democrat' ? '#2166d4' : '#d42121',
            charisma: 40 + s.charisma,
            debate: 40 + s.debate,
            mediaHandling: 40 + s.mediaHandling,
            scandalResistance: 40 + s.scandalResistance,
            viralPotential: 40 + s.viralPotential,
            donorTrust: 40 + s.donorTrust,
            baseEnthusiasm: 45 + Math.round((s.charisma + s.viralPotential) / 2.5),
            eliteSupport: 40 + Math.round(s.donorTrust * 0.8),
            crossoverAppeal: b.elasticity > 60 ? 45 : 62,
            ideologicalElasticity: b.elasticity,
            fatigueFactor: 35,
            isCustom: true,
            appearance: { ...b.appearance },
            strengths: [
                'A fresh face with no baggage the opposition has found — yet',
                40 + s.charisma >= 60 ? 'Natural magnetism on the rope line' : 'A disciplined, workmanlike campaigner',
                40 + s.viralPotential >= 60 ? 'Clips travel: built for the algorithm era' : 'Prefers substance to spectacle',
            ],
            vulnerabilities: [
                'Opposition attack line: an untested newcomer on the national stage',
                lowRes ? 'A thin paper trail invites aggressive opposition research' : 'The establishment wonders where the loyalty lies',
                40 + s.debate < 55 ? 'Debate coaches privately worry about unscripted moments' : 'High expectations are their own hazard',
            ],
        };
        window.CandidateData.custom = window.CandidateData.custom || [];
        const profile = window.CandidateData.customProfile(cand);
        if (!profile) { this.showToast('Enter a readable candidate name.', 'warning'); return; }
        window.CandidateData.custom.push(profile);
        this.saveCustomCandidatesToStorage();
        this.closeModal();
        this.rosterTab = 'custom';
        this.showToast(`${cand.name} enters the race!`, 'success');
        this.renderSetupStep();
    },

    deleteCustomCandidate(id) {
        window.CandidateData.custom = (window.CandidateData.custom || []).filter(c => c.id !== id);
        this.saveCustomCandidatesToStorage();
        this.showToast('Candidate removed.', 'info');
        this.renderSetupStep();
    },

    getRosterPool(party, tab) {
        const key = party === 'democrat' ? 'democrats' : 'republicans';
        if (tab === 'legends') return window.LegendData ? window.LegendData[key] : [];
        if (tab === 'custom') {
            return (window.CandidateData.custom || []).filter(c =>
                (party === 'democrat') === (c.party === 'Democrat'));
        }
        return window.CandidateData[key];
    },

    renderRosterStage(party, selected, isOpponent) {
        const tabs = [
            { id: 'modern', label: '2028 FIELD' },
            { id: 'legends', label: '🏛️ LEGENDS' },
            { id: 'custom', label: '✨ MY CANDIDATES' },
        ];
        const pool = this.getRosterPool(party, this.rosterTab);
        const cards = pool.map(c => this.renderCandidateCard(c, selected, isOpponent)).join('');
        const createCard = this.rosterTab === 'custom' && !isOpponent ? `
            <button type="button" class="candidate-card create-candidate-card" data-setup-focus="new-custom" onclick="GameUI.showCandidateBuilder()">
                <strong>＋ Create a candidate</strong>
                <span class="text-muted">Choose their name, look, and campaign strengths.</span>
            </button>` : '';
        const emptyNote = !pool.length && !createCard
            ? `<div class="text-muted" style="padding:2rem;text-align:center;">No ${this.rosterTab === 'custom' ? 'custom candidates for this party yet — create one from your own nominee step' : 'candidates here'}.</div>`
            : '';
        return `
            <div class="roster-tabs" role="group" aria-label="Candidate roster">
                ${tabs.map(t => `<button class="roster-tab ${this.rosterTab === t.id ? 'active' : ''}" aria-pressed="${this.rosterTab === t.id}" data-setup-focus="roster-${t.id}" onclick="GameUI.setRosterTab('${t.id}')">${t.label}</button>`).join('')}
            </div>
            <label class="roster-filter" for="roster-search">Find a politician <input id="roster-search" class="roster-search" type="search" placeholder="Name, state, or trait" oninput="GameUI.filterRoster(this.value)"></label>
            <p id="roster-search-status" class="roster-search-status" role="status"></p>
            <div class="candidate-grid">${createCard}${cards}</div>${emptyNote}
            ${this.rosterTab === 'custom' && pool.length ? `
            <div class="custom-manage-row">
                ${pool.map(c => `<button class="btn btn-sm btn-ghost" onclick="GameUI.deleteCustomCandidate('${c.id}')">🗑 ${c.name}</button>`).join('')}
            </div>` : ''}`;
    },

    setRosterTab(tab) {
        this.rosterTab = tab;
        this.renderSetupStep();
    },

    selectCandidate(candidateId, isOpponent) {
        const allCandidates = [
            ...window.CandidateData.democrats, ...window.CandidateData.republicans,
            ...(window.LegendData ? [...window.LegendData.democrats, ...window.LegendData.republicans] : []),
            ...(window.CandidateData.custom || []),
        ];
        const candidate = allCandidates.find(c => c.id === candidateId);
        if (!candidate) return;
        if(isOpponent && window.People.key(candidate)===window.People.key(this.getPlayerCandidateSelection())) {
            this.showToast('Choose a different person for the opposing ticket.','warning');return;
        }

        if (isOpponent) {
            if (candidate.party === 'Democrat') this.selectedDemocrat = candidate;
            else this.selectedRepublican = candidate;
        } else {
            if (this.getPlayerCandidateSelection()?.id !== candidateId) {
                this.setupPlatform = null;
                this.selectedVP = null;
            }
            if (candidate.party === 'Democrat') this.selectedDemocrat = candidate;
            else this.selectedRepublican = candidate;
        }
        this.renderSetupStep();
    },

    nextSetupStep() {
        // Validation
        if (this.setupStep === 2 && !this.playerParty) {
            this.showToast('Please choose a party', 'warning');
            return;
        }
        if (this.setupStep === 3) {
            const sel = this.playerParty === 'democrat' ? this.selectedDemocrat : this.selectedRepublican;
            if (!sel) { this.showToast('Please choose your candidate', 'warning'); return; }
        }
        if (this.setupStep === 4) {
            const sel = this.playerParty === 'democrat' ? this.selectedRepublican : this.selectedDemocrat;
            if (!sel) { this.showToast('Please choose an opponent', 'warning'); return; }
        }

        if (this.setupStep === 5 && !this.selectedVP) {
            this.showToast('Please choose a running mate', 'warning');
            return;
        }

        if (this.setupStep >= 8) {
            this.launchGame();
            return;
        }
        this.jumpToSetupStep(this.setupStep + 1);
    },

    prevSetupStep() {
        if (this.setupStep === 2) this.showScreen('title');
        else this.jumpToSetupStep(this.setupStep - 1);
    },

    launchGame() {
        const playerCand = this.getPlayerCandidateSelection();
        const oppCand = this.getOpponentCandidateSelection();
        const playerVP = this.selectedVP;
        window.GameEngine.initGame(playerCand, oppCand, this.selectedMode, this.selectedDifficulty,this.scenarioSeed);
        window.SaveStore.beginCareer(window.GameEngine.state);
        const opponentVP = window.VPData.chooseRunningMate(oppCand);
        window.GameEngine.assignRunningMates(playerVP, opponentVP);
        if (this.setupPlatform) window.GameEngine.state.platform = { ...this.setupPlatform };

        // Apply campaign perk bonuses
        const perks = this.campaignPerks;
        const c = window.GameEngine.state.campaign;
        const f = window.GameEngine.state.finances;

        if (perks.warChest > 0) {
            const bonus = perks.warChest * 1500000;
            window.CampaignFinance.post(bonus,'party_launch_support');
        }
        if (perks.groundSwell > 0) {
            c.enthusiasm += perks.groundSwell * 5;
            c.baseTurnout += perks.groundSwell * 3;
        }
        if (perks.mediaDarling > 0) {
            c.mediaScore += perks.mediaDarling * 8;
        }
        if (perks.partyMachine > 0) {
            c.groundGame += perks.partyMachine * 5;
            c.surrogateStrength += perks.partyMachine * 5;
        }
        if (perks.digitalArmy > 0) {
            c.onlineInfluence += perks.digitalArmy * 8;
        }
        if (perks.teflonCandidate > 0) {
            c.scandalVulnerability = Math.max(0, c.scandalVulnerability - perks.teflonCandidate * 10);
        }

        window.GameEngine.state.campaignPosture = 'positive';
        window.CampaignDepth.generatePolls(window.GameEngine.state);
        this.showScreen('game');
        this.renderGameScreen();
        try {
            localStorage.setItem('election2028_matchup', JSON.stringify({
                selectedDemocrat: this.selectedDemocrat.id, selectedRepublican: this.selectedRepublican.id,
                selectedVP: this.selectedVP?.id, playerParty: this.playerParty, selectedDifficulty: this.selectedDifficulty,
                campaignPerks: this.campaignPerks, setupPlatform: this.setupPlatform
            }));
        } catch { /* The game is still playable when browser storage is disabled. */ }
        this.autoSave();
        this.showToast(`Campaign launched! ${playerCand.name} / ${playerVP ? playerVP.name : 'TBD'} is on the ballot.`, 'success');
    },

    // ═══════════════════════════════════════════════
    // MAIN GAME SCREEN
    // ═══════════════════════════════════════════════
    renderGameScreen() {
        this.updateTopBar();
        this.renderActionPanel();
        this.renderCenterContent();
        this.renderIntelPanel();
        if (this.isMobile) this.switchMobileTab(this.mobileActiveTab || 'map', true);
    },

    updateTopBar() {
        const gs = window.GameEngine.state;
        if (!gs) return;
        const topBar = document.getElementById('game-top-bar');
        const polling = window.GameEngine.getObservedPolling();
        const map = window.GameEngine.calculateElectoralMap(polling);
        const weekLabel = window.GameEngine.getWeekLabel();

        const momClass = gs.campaign.momentum > 5 ? 'momentum-up' : gs.campaign.momentum < -5 ? 'momentum-down' : 'momentum-flat';
        const momIcon = gs.campaign.momentum > 5 ? '▲' : gs.campaign.momentum < -5 ? '▼' : '—';

        const pColor = this.getPlayerColorVar();
        const oColor = this.getOpponentColorVar();
        const playerTicketLabel = gs.playerTicket && gs.playerTicket.vp ? `${gs.playerCandidate.name} / ${gs.playerTicket.vp.name}` : gs.playerCandidate.name;
        const opponentTicketLabel = gs.opponentTicket && gs.opponentTicket.vp ? `${gs.opponentCandidate.name} / ${gs.opponentTicket.vp.name}` : gs.opponentCandidate.name;
        topBar.innerHTML = `
            <div class="top-bar-left">
                <div class="topbar-brand-block">
                    <div class="topbar-brand">E<span>28</span></div>
                    <div class="topbar-week">${weekLabel}</div>
                </div>
                <span class="phase-badge ${gs.phase === 'primary' ? 'phase-primary' : 'phase-general'}">${gs.phase}</span>
                <div class="ticket-strip ticket-strip-stack">
                    <span class="ticket-chip ${this.getPlayerColorClass()}">${playerTicketLabel}</span>
                    <span class="ticket-chip ${this.getOpponentColorClass()}">${opponentTicketLabel}</span>
                </div>
            </div>
            <div class="top-bar-center">
                <div class="polling-pill polling-pill-large">
                    <span class="topbar-kicker">National</span>
                    <span style="color:${pColor}">You ${Math.round(window.GameEngine.calculateNationalPolling(true,'player',polling))}%</span>
                    <span class="text-muted">vs</span>
                    <span style="color:${oColor}">Opp ${Math.round(window.GameEngine.calculateNationalPolling(true,'opponent',polling))}%</span>
                </div>
                ${gs.phase === 'primary' && gs.primary ? `
                <div class="polling-pill">
                    <span class="topbar-kicker">Delegates</span>
                    <span style="color:${pColor}">${gs.primary.playerDelegates}</span>
                    <span class="text-muted">/ ${window.GameConstants.PRIMARY.DELEGATES_TO_CLINCH}</span>
                </div>` : `
                <div class="polling-pill">
                    <span class="topbar-kicker">EV</span>
                    <span style="color:${pColor}">${map.playerEV}</span>
                    <span class="text-muted">to</span>
                    <span style="color:${oColor}">${map.opponentEV}</span>
                </div>`}
                <div class="polling-pill">
                    <span class="topbar-kicker">Risk</span>
                    <span>${Math.round(gs.campaign.scandalVulnerability)}/100</span>
                </div>
                ${window.GameEngine.getAngerLevel() === 'SEVERE' || window.GameEngine.getAngerLevel() === 'HIGH' ? `
                <div class="polling-pill threat-pill ${window.GameEngine.getAngerLevel() === 'SEVERE' ? 'threat-severe' : ''}">
                    <span class="topbar-kicker">Threat</span>
                    <span>🔥 ${window.GameEngine.getAngerLevel()}</span>
                </div>` : ''}
                ${gs.hospitalized > 0 ? `
                <div class="polling-pill hospital-pill">
                    <span class="topbar-kicker">Recovery</span>
                    <span>✚ ${gs.hospitalized}w</span>
                </div>` : ''}
            </div>
            <div class="top-bar-right">
                <div class="campaign-status" aria-label="Campaign resources">
                    <div class="cash-display" aria-label="Campaign cash $${this.formatMoney(gs.finances.cashOnHand)}">$${this.formatMoney(gs.finances.cashOnHand)}</div>
                    <span class="action-slots">${3-(gs.commandState?.week===gs.week?gs.commandState.used:0)}/3 actions</span>
                    <div class="momentum-display ${momClass}" title="Momentum">${momIcon} <span>${Math.round(Math.abs(gs.campaign.momentum))}</span></div>
                </div>
                <div class="campaign-controls">
                    <button type="button" class="btn btn-sm mobile-quick-ads" onclick="GameUI.showAdBuyModal()">Plan ads</button>
                    ${gs.concurrentCampaign?'<button class="btn btn-sm campaign-govern" onclick="GameUI.openGoverning()">GOVERN</button>':''}
                    <button class="btn btn-sm campaign-save" aria-label="Save game" title="Save game" onclick="GameUI.saveGame()" ${gs.difficulty==='iron'?'disabled':''}>💾</button>
                    <button class="btn btn-primary btn-sm campaign-advance" onclick="GameUI.handleEndWeek()">ADVANCE →</button>
                </div>
            </div>`;
    },

    renderActionPanel() {
        const gs=window.GameEngine.state;
        const panel = document.getElementById('game-left-panel');
        panel.innerHTML = `
            <div class="panel-section">
                <div class="panel-section-title">Campaign</div>
                <button class="btn action-btn" onclick="GameUI.useCandidateMove()" ${gs.hookUsed?'disabled':''}><span class="action-icon">⭐</span><span class="action-copy"><span class="action-label">${window.CandidateHooks.get(gs.playerCandidate).name}</span><span class="action-desc">${window.CandidateHooks.describe(gs.playerCandidate)}</span></span></button>
                <button class="btn action-btn" onclick="GameUI.showVisitModal()">
                    <span class="action-icon">✈️</span>
                    <span class="action-copy"><span class="action-label">Visit State</span><span class="action-desc">Move the race in the closest battlegrounds.</span></span>
                    <span class="action-cost">$80K</span>
                </button>
                <button class="btn action-btn" onclick="GameUI.doActivity('rally')">
                    <span class="action-icon">📢</span>
                    <span class="action-copy"><span class="action-label">Hold Rally</span><span class="action-desc">Raise enthusiasm and dominate the local news cycle.</span></span>
                    <span class="action-cost">$60K</span>
                </button>
                <button class="btn action-btn" onclick="GameUI.doActivity('townhall')">
                    <span class="action-icon">🏛️</span>
                    <span class="action-copy"><span class="action-label">Town Hall</span><span class="action-desc">Win persuadable voters with a lower-cost stop.</span></span>
                    <span class="action-cost">$30K</span>
                </button>
                <button class="btn action-btn" onclick="GameUI.doActivity('podcast')">
                    <span class="action-icon">🎙️</span>
                    <span class="action-copy"><span class="action-label">Podcast Tour</span><span class="action-desc">Cheap reach for online influence and authenticity.</span></span>
                    <span class="action-cost">$5K</span>
                </button>
                ${window.InterviewSystem && window.InterviewSystem.isAvailable() ? `
                <button class="btn action-btn" onclick="GameUI.showInterviewVenues()">
                    <span class="action-icon">📺</span>
                    <span class="action-copy"><span class="action-label">TV Interview</span><span class="action-desc">A sit-down set-piece — pick your venue, survive the questions.</span></span>
                </button>` : `
                <button class="btn action-btn" disabled style="opacity:0.55;">
                    <span class="action-icon">📺</span>
                    <span class="action-copy"><span class="action-label">TV Interview</span><span class="action-desc">Requires a free action, a fresh question set, and a two-week booking interval.</span></span>
                </button>`}
            </div>
            <div class="panel-section">
                <div class="panel-section-title">Strategy</div>
                <button class="btn action-btn campaign-hq-btn" onclick="GameUI.showCampaignHQ()">
                    <span class="action-icon">🏢</span>
                    <span class="action-copy"><span class="action-label">Campaign HQ</span><span class="action-desc">Hire staff, build state organizations, track voter blocs, and read internal polls.</span></span>
                </button>
                <button class="btn action-btn" onclick="GameUI.showAdBuyModal()">
                    <span class="action-icon">📡</span>
                    <span class="action-copy"><span class="action-label">Run Ads</span><span class="action-desc">Choose the state, channel, budget, and message tone.</span></span>
                </button>
                <button class="btn action-btn" onclick="GameUI.doActivity('oppoResearch')">
                    <span class="action-icon">🔍</span>
                    <span class="action-copy"><span class="action-label">Oppo Research</span><span class="action-desc">Hunt for vulnerabilities before the other side lands a hit.</span></span>
                    <span class="action-cost">$150K</span>
                </button>
                <button class="btn action-btn" onclick="GameUI.showCoalitionModal()">
                    <span class="action-icon">🤝</span>
                    <span class="action-copy"><span class="action-label">Build Coalition</span><span class="action-desc">Target a voter bloc and deepen your turnout machine.</span></span>
                </button>
                <button class="btn action-btn" onclick="GameUI.doActivity('debatePrep')">
                    <span class="action-icon">📋</span>
                    <span class="action-copy"><span class="action-label">Debate Prep</span><span class="action-desc">Spend one action to strengthen an answer at the next debate. ${gs.debatePreparation || 0}/3 answers prepared.</span></span>
                </button>
                <button class="btn action-btn" onclick="GameUI.showPlatformModal()">
                    <span class="action-icon">🧭</span>
                    <span class="action-copy"><span class="action-label">Platform</span><span class="action-desc">Review your positions — or reposition, and eat the flip-flop.</span></span>
                </button>
                <button class="btn action-btn ${window.GameEngine.state.securityDetail ? 'security-active' : ''}" onclick="GameUI.buySecurityDetail()">
                    <span class="action-icon">🛡️</span>
                    <span class="action-copy"><span class="action-label">Security Detail ${window.GameEngine.state.securityDetail ? '<span style="font-size:0.65rem;color:var(--accent-green);">ACTIVE</span>' : ''}</span><span class="action-desc">Enhanced protection: fewer threats, better odds if one comes.</span></span>
                    ${window.GameEngine.state.securityDetail ? '' : '<span class="action-cost">$500K</span>'}
                </button>
            </div>
            <div class="panel-section">
                <div class="panel-section-title">Money</div>
                <button class="btn action-btn fundraising-blitz-btn" onclick="GameUI.startFundraisingBlitz()">
                    <span class="action-icon">💰</span>
                    <span class="action-copy"><span class="action-label">Fundraising Blitz</span><span class="action-desc">Spend the week dialing for dollars and refill the war chest.</span></span>
                    <span class="action-cost" style="color:var(--accent-green);">$1.5-3M</span>
                </button>
                <button class="btn action-btn" onclick="GameUI.doActivity('fieldOffice')">
                    <span class="action-icon">🏢</span>
                    <span class="action-copy"><span class="action-label">Field Training</span><span class="action-desc">Improve national organizing and turnout. Use Campaign HQ to build state offices.</span></span>
                    <span class="action-cost">$200K</span>
                </button>
                <button class="btn action-btn" onclick="GameUI.doActivity('surrogateDeployment')">
                    <span class="action-icon">🗣️</span>
                    <span class="action-copy"><span class="action-label">Deploy Surrogates</span><span class="action-desc">Put validators on local television and at local stops.</span></span>
                    <span class="action-cost">$40K</span>
                </button>
                ${window.GameEngine.state.week >= window.GameConstants.EARLY_VOTE.START_WEEK ? `
                <button class="btn action-btn" onclick="GameUI.doActivity('gotv')" style="border-color:var(--accent-yellow);">
                    <span class="action-icon">🗳️</span>
                    <span class="action-label">GOTV Push <span style="font-size:0.65rem;color:var(--accent-yellow);">EARLY VOTE</span></span>
                    <span class="action-cost">$250K</span>
                </button>` : ''}
            </div>
            <div class="panel-section">
                <div class="panel-section-title">Posture</div>
                <button type="button" class="strategy-option ${(gs.campaignPosture || 'positive') === 'positive' ? 'selected' : ''}" aria-pressed="${(gs.campaignPosture || 'positive') === 'positive'}" onclick="GameUI.setStrategy('positive')">
                    <span class="strategy-icon">☀️</span>
                    <div class="strategy-info"><h4>Go Positive</h4><p>Build approval, win persuadables</p></div>
                </button>
                <button type="button" class="strategy-option ${gs.campaignPosture === 'contrast' ? 'selected' : ''}" aria-pressed="${gs.campaignPosture === 'contrast'}" onclick="GameUI.setStrategy('contrast')">
                    <span class="strategy-icon">⚖️</span>
                    <div class="strategy-info"><h4>Contrast</h4><p>Balanced offense and defense</p></div>
                </button>
                <button type="button" class="strategy-option ${gs.campaignPosture === 'negative' ? 'selected' : ''}" aria-pressed="${gs.campaignPosture === 'negative'}" onclick="GameUI.setStrategy('negative')">
                    <span class="strategy-icon">🔥</span>
                    <div class="strategy-info"><h4>Scorched Earth</h4><p>Destroy opponent at any cost</p></div>
                </button>
            </div>`;
    },

    showCampaignHQ() {
        const gs = window.GameEngine.state;
        const CD = window.CampaignDepth;
        const hq = CD.ensure(gs);
        CD.recalculate(hq);
        const staff = Object.entries(CD.STAFF).map(([role, def]) => {
            const hired = hq.staff[role];
            if (hired) return `<div class="hq-staff-card hired"><div class="hq-card-icon">${def.icon}</div><div><span>${def.label}</span><strong>${hired.name}</strong><small>Skill ${hired.skill} · Loyalty ${Math.round(hired.loyalty)} · Burnout ${Math.round(hired.burnout)}%</small></div></div>`;
            return `<div class="hq-staff-card"><div class="hq-card-icon">${def.icon}</div><div class="hq-staff-main"><span>${def.label}</span>${def.candidates.map(c => `<div class="staff-candidate"><div><strong>${c.name}</strong><small>${c.trait} · Skill ${c.skill}<br>${c.effect}</small></div><button class="btn btn-sm" ${gs.finances.cashOnHand < c.hire ? 'disabled' : ''} onclick="GameUI.hireCampaignStaff('${role}','${c.id}')">HIRE ${CD.money(c.hire)}</button></div>`).join('')}</div></div>`;
        }).join('');
        const observed = window.GameEngine.getObservedPolling();
        const battlegrounds = window.StateData.filter(s => s.isBattleground).sort((a,b) => {
            const pa = observed[a.id], pb = observed[b.id];
            return Math.abs(pa.player-pa.opponent)-Math.abs(pb.player-pb.opponent);
        }).slice(0,10);
        const officeStates = new Set([
            ...Object.keys(hq.offices),
            ...(window.GameEngine.upcomingPrimaryContest()?.states || []),
            ...battlegrounds.map(state => state.id)
        ]);
        const offices = [...officeStates].map(id => window.StateData.find(state => state.id === id)).filter(Boolean).map(st => {
            const office = hq.offices[st.id] || { level:0, organizers:0, contact:0 };
            const nextCost = [300000,475000,700000][office.level];
            return `<div class="hq-office"><div><strong>${st.name}</strong><small>LEVEL ${office.level} · ${office.organizers} ORGANIZERS · CONTACT ${Math.round(office.contact)}%${office.level ? ' · ' + CD.money(office.level * 45000) + '/wk' : ''}</small></div><div><button class="btn btn-sm" ${office.level >= 3 || gs.finances.cashOnHand < nextCost ? 'disabled' : ''} onclick="GameUI.upgradeFieldOffice('${st.id}')">${office.level >= 3 ? 'MAXIMUM' : `UPGRADE ${CD.money(nextCost)} + $45K/wk`}</button>
                ${office.level ? `<button type="button" class="btn btn-sm" aria-label="Close ${st.name} field office" onclick="GameUI.closeFieldOffice('${st.id}')">CLOSE OFFICE</button>` : ''}</div></div>`;
        }).join('');
        const blocs = hq.blocs.map(b => `<div class="hq-bloc"><span>${b.icon} ${b.name}</span><strong>${b.support.toFixed(0)}% SUPPORT</strong><div class="hq-meter"><i style="width:${b.support}%"></i></div><small>Turnout ${b.turnout.toFixed(0)} · Contact ${b.contact.toFixed(0)} · ${b.issue}</small></div>`).join('');
        const polls = battlegrounds.map(st => {
            const poll = CD.getPoll(st.id); if (!poll) return '';
            const leader = poll.margin >= 0 ? gs.playerCandidate.name.split(' ').pop() : gs.opponentCandidate.name.split(' ').pop();
            const internal = poll.internal ? `<small>INTERNAL: ${poll.internal.margin >= 0 ? 'YOU' : 'OPP'} +${Math.abs(poll.internal.margin).toFixed(1)} ±${poll.internal.moe.toFixed(1)}</small>` : '<small>Hire a pollster to unlock internal modeling.</small>';
            return `<div class="hq-poll"><span>${st.id} · ${st.electoralVotes} EV</span><strong>${leader.toUpperCase()} +${Math.abs(poll.margin).toFixed(1)}</strong><em>±${poll.moe.toFixed(1)} · n=${poll.sample}</em>${internal}</div>`;
        }).join('');
        const outlook = CD.budgetOutlook(gs);
        const balance = (outlook.expectedCash < 0 ? '−$' : '$') + this.formatMoney(Math.abs(outlook.expectedCash));
        this.showModal('🏢 CAMPAIGN HEADQUARTERS', `<div class="hq-summary"><div><span>OPERATION</span><strong>${hq.operationScore}</strong></div><div><span>WEEKLY PAYROLL</span><strong>${CD.money(hq.weeklyPayroll)}</strong></div><div><span>FIELD STATES</span><strong>${Object.keys(hq.offices).length}</strong></div><div><span>CASH</span><strong>$${this.formatMoney(gs.finances.cashOnHand)}</strong></div></div>
            <p class="text-muted">Estimated next week: $${this.formatMoney(outlook.expectedIncome)} raised · $${this.formatMoney(outlook.obligations)} committed · ${balance} balance before new purchases.</p>
            <div class="hq-tabs"><section><h4>CAMPAIGN STAFF</h4><div class="hq-staff-grid">${staff}</div></section><section><h4>FIELD ORGANIZATION</h4><div class="hq-office-list">${offices}</div></section><section><h4>VOTER COALITION</h4><div class="hq-bloc-grid">${blocs}</div></section><section><h4>POLLING INTELLIGENCE</h4><p class="text-muted">Published polls have sampling uncertainty. A pollster unlocks a second, narrower estimate.</p><div class="hq-poll-grid">${polls}</div></section></div>`);
    },

    hireCampaignStaff(role, candidateId) {
        const result = window.CampaignDepth.hire(role, candidateId);
        this.showToast(result.message, result.ok ? 'success' : 'warning');
        if (result.ok) { this.autoSave(); this.updateTopBar(); this.showCampaignHQ(); }
    },

    upgradeFieldOffice(stateId) {
        const result = window.CampaignDepth.openOffice(stateId);
        this.showToast(result.message, result.ok ? 'success' : 'warning');
        if (result.ok) { this.autoSave(); this.updateTopBar(); this.showCampaignHQ(); }
    },

    closeFieldOffice(stateId) {
        const result = window.CampaignDepth.closeOffice(stateId);
        this.showToast(result.message, result.ok ? 'success' : 'warning');
        if (result.ok) { this.updateTopBar(); this.showCampaignHQ(); }
    },

    setStrategy(strategy) {
        window.GameEngine.state.campaignPosture = strategy;
        this.renderActionPanel();
        this.autoSave();
    },

    // ═══════════════════════════════════════════════
    // CENTER CONTENT (Map + Details)
    // ═══════════════════════════════════════════════
    renderCenterContent() {
        const center = document.getElementById('game-center');
        const gs = window.GameEngine.state;

        // Summary cards
        const c = gs.campaign;
        center.innerHTML = `
            <details class="campaign-summary"><summary>Campaign indicators · Approval ${Math.round(c.approval)}% · Ground game ${Math.round(c.groundGame)}</summary><div class="summary-cards">
                <div class="summary-card">
                    <div class="summary-card-header"><span class="summary-card-kicker">Approval</span><span class="summary-card-icon">👥</span></div>
                    <div class="sc-value ${c.approval > 50 ? 'text-green' : c.approval < 40 ? 'text-red' : ''}">${Math.round(c.approval)}%</div>
                    <div class="sc-label">National mood toward your campaign</div>
                </div>
                <div class="summary-card">
                    <div class="summary-card-header"><span class="summary-card-kicker">Base Energy</span><span class="summary-card-icon">🔥</span></div>
                    <div class="sc-value">${Math.round(c.enthusiasm)}</div>
                    <div class="sc-label">How ready your voters are to show up</div>
                </div>
                <div class="summary-card">
                    <div class="summary-card-header"><span class="summary-card-kicker">Media</span><span class="summary-card-icon">📰</span></div>
                    <div class="sc-value">${Math.round(c.mediaScore)}</div>
                    <div class="sc-label">Press treatment and message control</div>
                </div>
                <div class="summary-card">
                    <div class="summary-card-header"><span class="summary-card-kicker">Field</span><span class="summary-card-icon">🗺️</span></div>
                    <div class="sc-value">${Math.round(c.groundGame)}</div>
                    <div class="sc-label">On-the-ground organization and turnout</div>
                </div>
                <div class="summary-card">
                    <div class="summary-card-header"><span class="summary-card-kicker">Digital</span><span class="summary-card-icon">📱</span></div>
                    <div class="sc-value">${Math.round(c.onlineInfluence)}</div>
                    <div class="sc-label">Reach and viral potential across platforms</div>
                </div>
                <div class="summary-card">
                    <div class="summary-card-header"><span class="summary-card-kicker">Finance</span><span class="summary-card-icon">💵</span></div>
                    <div class="sc-value">${Math.round(c.donorConfidence)}</div>
                    <div class="sc-label">How comfortable donors feel backing you</div>
                </div>
            </div>

            </details>
            ${gs.phase==='primary'?this.buildPrimaryScoreboard(gs):''}
            <div class="tab-bar campaign-tabs" role="group" aria-label="Campaign reports">
                ${[['map','Electoral Map'],['events',`Events${this.weeklyEvents.length ? ` (${this.weeklyEvents.length})` : ''}`],['stats','Campaign Stats'],['history','History']].map(([id,label]) =>
                    `<button class="tab-btn ${this.activeTab === id ? 'active' : ''}" data-report="${id}" aria-controls="center-tab-content" aria-pressed="${this.activeTab === id}" onclick="GameUI.switchTab('${id}')">${label}</button>`
                ).join('')}
            </div>

            <div id="center-tab-content"></div>`;

        this.renderTabContent();
    },

    switchTab(tab) {
        this.activeTab = tab;
        document.querySelectorAll('.campaign-tabs [data-report]').forEach(button => {
            const active = button.dataset.report === tab;
            button.classList.toggle('active',active);
            button.setAttribute('aria-pressed',String(active));
        });
        this.renderTabContent();
    },

    renderTabContent() {
        const container = document.getElementById('center-tab-content');
        if (!container) return;

        switch (this.activeTab) {
            case 'map':
                if (this.mapViewMode === 'list') {
                    this.renderMapListView(container);
                } else {
                    this.renderMap(container);
                }
                break;
            case 'events': this.renderEventsTab(container); break;
            case 'stats': this.renderStatsTab(container); break;
            case 'history': this.renderHistoryTab(container); break;
        }
    },

    // ═══════════════════════════════════════════════
    // MAP
    // ═══════════════════════════════════════════════
    renderMap(container) {
        const gs = window.GameEngine.state;
        const polling = window.GameEngine.getObservedPolling();
        const map = window.GameEngine.calculateElectoralMap(polling);
        const battlegroundCount = window.StateData.filter((state) => state.isBattleground).length;
        const leaningCount = Object.values(polling).filter(poll => Math.abs(poll.player - poll.opponent) <= 6).length;

        // Build SVG map using real state shapes
        const svgMap = window.USMapPaths ? this.buildSVGMap(gs,{ polling }) : this.buildFallbackMap(gs,polling);

        container.innerHTML = `
            <div class="map-stage-shell">
                <div class="map-stage-header">
                    <div>
                        <div class="map-stage-kicker">Electoral Map</div>
                        <h3 class="map-stage-title">Race board</h3>
                        <div class="map-stage-copy">Projection from published polls</div>
                    </div>
                    <div class="map-stage-meta">
                        <div class="map-stage-meta-card">
                            <span>Battlegrounds</span>
                            <strong>${battlegroundCount}</strong>
                        </div>
                        <div class="map-stage-meta-card">
                            <span>Close States</span>
                            <strong>${leaningCount}</strong>
                        </div>
                    </div>
                </div>
                <div class="map-scoreboard-shell">
                    <div class="map-score-card ${this.getPlayerColorClass()}">
                        <div class="map-score-label">${gs.playerCandidate.name.split(' ').pop()}</div>
                        <div class="map-score-value">${map.playerEV}</div>
                    </div>
                    <div class="map-score-track-shell">
                        <div class="map-score-track">
                            <div class="map-score-fill ${this.getPlayerColorClass()}" style="width:${(map.playerEV / 538) * 100}%"></div>
                            <div class="map-score-marker"></div>
                            <div class="map-score-fill ${this.getOpponentColorClass()} map-score-fill-opponent" style="width:${(map.opponentEV / 538) * 100}%"></div>
                        </div>
                        <div class="map-score-target">270 to win</div>
                    </div>
                    <div class="map-score-card ${this.getOpponentColorClass()}">
                        <div class="map-score-label">${gs.opponentCandidate.name.split(' ').pop()}</div>
                        <div class="map-score-value">${map.opponentEV}</div>
                    </div>
                </div>
                ${this.renderStateBrowseControls('List view')}
                <div class="us-map-container svg-map-container map-stage-frame">
                    <div class="map-stage-grid"></div>
                    ${svgMap}
                </div>
                <div class="map-legend map-legend-inline">
                    <div class="legend-item"><div class="legend-color" style="background:#1a47a0"></div>Safe D</div>
                    <div class="legend-item"><div class="legend-color" style="background:#2d6fd4"></div>Lean D</div>
                    <div class="legend-item"><div class="legend-color" style="background:#5a9ae8"></div>Tilt D</div>
                    <div class="legend-item"><div class="legend-color" style="background:#8855aa"></div>Toss-Up</div>
                    <div class="legend-item"><div class="legend-color" style="background:#e85a5a"></div>Tilt R</div>
                    <div class="legend-item"><div class="legend-color" style="background:#d42d2d"></div>Lean R</div>
                    <div class="legend-item"><div class="legend-color" style="background:#a01a1a"></div>Safe R</div>
                </div>
            </div>
            <div id="state-detail-area" class="state-detail-target" role="region" aria-label="State dossier" tabindex="-1"></div>`;
        if (this.selectedMapState) this.handleStateClick(this.selectedMapState,false,polling);
    },

    renderStateBrowseControls(viewLabel) {
        const options = [...window.StateData].sort((a,b) => a.name.localeCompare(b.name));
        return `<div class="state-browse-controls">
            <label for="state-browse">State dossier</label>
            <select id="state-browse" aria-controls="state-detail-area" onchange="GameUI.handleStateClick(this.value)">
                <option value="">Choose a state</option>
                ${options.map(state => `<option value="${state.id}" ${this.selectedMapState === state.id ? 'selected' : ''}>${state.name}</option>`).join('')}
            </select>
            <button type="button" class="btn btn-sm" id="state-view-toggle" onclick="GameUI.toggleMapView()">${viewLabel}</button>
        </div>`;
    },

    buildSVGMap(gs, opts={}) {
        const mapData = window.USMapPaths;
        const viewBox = mapData.viewBox || '0 0 960 600';
        const paths = [];
        const labels = [];
        const polling = opts.polling || window.GameEngine.getObservedPolling();
        const states = new Map(window.StateData.map(state => [state.id,state]));
        const target = (id,label) => opts.fillOverride ? ' aria-hidden="true"' :
            ` role="button" tabindex="0" aria-label="${label}" aria-controls="state-detail-area" aria-pressed="${this.selectedMapState === id}" onclick="GameUI.handleStateClick('${id}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();GameUI.handleStateClick('${id}')}"`;

        for (const [abbr, data] of Object.entries(mapData.states)) {
            const poll = polling[abbr];
            const st = states.get(abbr);
            if (!poll || !st) continue;

            const margin = poll.player - poll.opponent;
            const colorClass = this.getStateColorClass(margin, st.isBattleground);
            const override = opts.fillOverride ? opts.fillOverride(abbr) : null;
            const fillColor = override || this.getMapFillColor(colorClass);
            const playerVP = gs.playerTicket ? gs.playerTicket.vp : null;
            const opponentVP = gs.opponentTicket ? gs.opponentTicket.vp : null;
            const playerTouched = !opts.fillOverride && window.VPData && window.VPData.optionTouchesState(playerVP, abbr);
            const opponentTouched = !opts.fillOverride && window.VPData && window.VPData.optionTouchesState(opponentVP, abbr);
            const strokeColor = opts.fillOverride ? 'rgba(255,255,255,0.25)'
                : st.isBattleground ? '#f1c40f'
                : playerTouched ? '#3ddad7'
                : opponentTouched ? '#ffb366'
                : 'rgba(255,255,255,0.25)';
            const strokeWidth = opts.fillOverride ? '0.5'
                : st.isBattleground ? '1.5'
                : (playerTouched || opponentTouched) ? '1.5' : '0.5';
            const title = `${st.name}: ${Math.round(poll.player)}% - ${Math.round(poll.opponent)}%` +
                `${playerTouched ? ' | Your VP footprint' : ''}${opponentTouched ? ' | Opponent VP footprint' : ''}`;

            paths.push(
                `<path data-state="${abbr}" class="state-path state-${abbr}" d="${data.d}" ` +
                `fill="${fillColor}" stroke="${strokeColor}" stroke-width="${strokeWidth}" ` +
                `${data.external ? ' aria-hidden="true"' : target(abbr, title)}>` +
                `<title>${title}</title></path>`
            );

            // Small NE states get side-stack chips instead of inline labels
            if (data.external) continue;

            const smallStates = ['VT', 'NH', 'WV', 'WY'];
            const fontSize = smallStates.includes(abbr) ? 10 : (st.electoralVotes > 15 ? 15 : st.electoralVotes > 8 ? 13 : 11);
            labels.push(
                `<text aria-hidden="true" x="${data.cx}" y="${data.cy}" text-anchor="middle" dominant-baseline="middle" ` +
                `font-size="${fontSize}" font-weight="700" fill="#fff" ` +
                `pointer-events="none" style="text-shadow:0 1px 2px rgba(0,0,0,0.7);">${abbr}</text>`
            );
        }

        // Side stack: small northeastern states as clickable chips (TV election map style)
        const stack = [];
        (mapData.sideStack || []).forEach((abbr, i) => {
            const data = mapData.states[abbr];
            const poll = polling[abbr];
            const st = states.get(abbr);
            if (!data || !poll || !st) return;

            const margin = poll.player - poll.opponent;
            const colorClass = this.getStateColorClass(margin, st.isBattleground);
            const override = opts.fillOverride ? opts.fillOverride(abbr) : null;
            const fillColor = override || this.getMapFillColor(colorClass);
            const strokeColor = st.isBattleground && !opts.fillOverride ? '#f1c40f' : 'rgba(255,255,255,0.25)';
            const title = `${st.name}: ${Math.round(poll.player)}% - ${Math.round(poll.opponent)}%`;
            const x = 960, y = 118 + i * 40;

            stack.push(
                `<g class="map-side-chip" data-state="${abbr}"${target(abbr,title)}>` +
                `<line x1="${data.cx}" y1="${data.cy}" x2="${x}" y2="${y + 14}" stroke="rgba(255,255,255,0.15)" stroke-width="0.75" pointer-events="none"/>` +
                `<rect x="${x}" y="${y}" width="30" height="28" rx="4" fill="${fillColor}" stroke="${strokeColor}" stroke-width="1.5" style="transition:fill 0.2s ease;"><title>${title}</title></rect>` +
                `<text x="${x + 15}" y="${y + 15}" text-anchor="middle" dominant-baseline="middle" font-size="12" font-weight="700" fill="#fff" pointer-events="none">${abbr}</text>` +
                `<text x="${x + 36}" y="${y + 15}" text-anchor="start" dominant-baseline="middle" font-size="10" fill="rgba(255,255,255,0.6)" pointer-events="none">${st.electoralVotes}</text>` +
                `</g>`
            );
        });

        // AI target markers: where the opponent is spending this week
        const markers = [];
        if (!opts.fillOverride && gs.opponentPlaybook && gs.opponentPlaybook.targets) {
            const oColor = gs.opponentCandidate && gs.opponentCandidate.color ? gs.opponentCandidate.color : '#d42121';
            for (const id of gs.opponentPlaybook.targets) {
                const data = mapData.states[id];
                if (!data || data.external) continue;
                markers.push(
                    `<text x="${data.cx + 14}" y="${data.cy - 12}" text-anchor="middle" font-size="13" font-weight="900" ` +
                    `fill="${oColor}" stroke="#0a0e17" stroke-width="0.6" pointer-events="none">⊕</text>`
                );
            }
        }

        return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" class="us-map-svg" role="${opts.fillOverride?'img':'group'}" aria-label="${opts.fillOverride?'Election results map':'Electoral map'}">` +
            `<style>` +
            `.state-path:hover { filter: brightness(1.3); }` +
            `.map-side-chip:hover rect { filter: brightness(1.3); }` +
            `</style>` +
            `<g>${paths.join('')}</g>` +
            `<g>${labels.join('')}</g>` +
            `<g class="map-side-stack">${stack.join('')}</g>` +
            `<g>${markers.join('')}</g>` +
            `</svg>`;
    },

    getMapFillColor(colorClass) {
        const colors = {
            'dem-safe': '#1a47a0',
            'dem-lean': '#2d6fd4',
            'dem-tilt': '#5a9ae8',
            'tossup': '#8855aa',
            'rep-tilt': '#e85a5a',
            'rep-lean': '#d42d2d',
            'rep-safe': '#a01a1a',
        };
        return colors[colorClass] || '#8855aa';
    },

    buildFallbackMap(gs,polling) {
        // Fallback to circle-based map if SVG paths aren't loaded
        let statesHTML = '';
        for (const st of window.StateData) {
            const poll = polling[st.id];
            if (!poll) continue;
            const margin = poll.player - poll.opponent;
            const colorClass = this.getStateColorClass(margin, st.isBattleground);
            const size = Math.max(18, Math.min(42, 12 + st.electoralVotes * 0.9));
            statesHTML += `<button type="button" class="map-state ${colorClass} ${st.isBattleground ? 'battleground' : ''}"
                style="left:${st.cx}%;top:${st.cy}%;width:${size}px;height:${size}px;margin-left:${-size/2}px;margin-top:${-size/2}px;"
                onclick="GameUI.handleStateClick('${st.id}')"
                aria-label="${st.name}: ${Math.round(poll.player)}% - ${Math.round(poll.opponent)}%">
                ${st.id}
            </button>`;
        }
        return statesHTML;
    },

    getStateColorClass(margin, isBattleground) {
        const isPlayerDem = window.GameEngine.state.playerParty === 'democrat';
        // margin > 0 means player leads; convert to dem margin
        let demMargin = isPlayerDem ? margin : -margin;

        if (demMargin > 15) return 'dem-safe';
        if (demMargin > 8) return 'dem-lean';
        if (demMargin > 2) return 'dem-tilt';
        if (demMargin < -15) return 'rep-safe';
        if (demMargin < -8) return 'rep-lean';
        if (demMargin < -2) return 'rep-tilt';
        return 'tossup';
    },

    // Helper: returns the correct party color class for player/opponent
    getPlayerColorClass() {
        const gs = window.GameEngine.state;
        return gs && gs.playerParty === 'republican' ? 'rep' : 'dem';
    },
    getOpponentColorClass() {
        const gs = window.GameEngine.state;
        return gs && gs.playerParty === 'republican' ? 'dem' : 'rep';
    },
    getPlayerColorVar() {
        const gs = window.GameEngine.state;
        return gs && gs.playerParty === 'republican' ? 'var(--rep-red-light)' : 'var(--dem-blue-light)';
    },
    getOpponentColorVar() {
        const gs = window.GameEngine.state;
        return gs && gs.playerParty === 'republican' ? 'var(--dem-blue-light)' : 'var(--rep-red-light)';
    },

    openCampaignState(stateId) {
        if (this.isMobile) this.switchMobileTab('map');
        else this.switchTab('map');
        this.handleStateClick(stateId);
    },

    handleStateClick(stateId, focus=true, polling=window.GameEngine.getObservedPolling()) {
        const st = window.StateData.find(s => s.id === stateId);
        const gs = window.GameEngine.state;
        const poll = polling[stateId];
        if (!st || !poll) return;

        const area = document.getElementById('state-detail-area');
        if (!area) return; // map rendered outside the war room (e.g. election night)
        this.selectedMapState = stateId;
        const selector = document.getElementById('state-browse');
        if (selector) selector.value = stateId;
        document.querySelectorAll('#center-tab-content [data-state][aria-pressed]').forEach(node =>
            node.setAttribute('aria-pressed', String(node.dataset.state === stateId)));
        const playerPct = Math.round(poll.player * 10) / 10;
        const oppPct = Math.round(poll.opponent * 10) / 10;
        const pName = gs.playerCandidate.name.split(' ').pop();
        const oName = gs.opponentCandidate.name.split(' ').pop();
        const trendIcon = poll.trend > 0.5 ? '<span class="poll-trend up">▲</span>' : poll.trend < -0.5 ? '<span class="poll-trend down">▼</span>' : '';
        const playerVP = gs.playerTicket ? gs.playerTicket.vp : null;
        const opponentVP = gs.opponentTicket ? gs.opponentTicket.vp : null;
        const ticketFactors = [];

        if (playerVP && window.VPData.optionTouchesState(playerVP, stateId)) {
            const homeStateBoost = window.VPData.getStateIdForName(playerVP.homeState) === stateId ? 'home-state' : 'regional';
            ticketFactors.push(`Your VP ${playerVP.name} adds a ${homeStateBoost} edge here.`);
        }
        if (opponentVP && window.VPData.optionTouchesState(opponentVP, stateId)) {
            const homeStateBoost = window.VPData.getStateIdForName(opponentVP.homeState) === stateId ? 'home-state' : 'regional';
            ticketFactors.push(`${opponentVP.name} gives the opposition a ${homeStateBoost} edge here.`);
        }

        // Top issues for this state
        const issues = st.issueSalience;
        const topIssues = Object.entries(issues).sort((a, b) => b[1] - a[1]).slice(0, 5);

        area.innerHTML = `
            <div class="state-detail">
                <div class="state-detail-header">
                    <h3>${st.name} ${trendIcon}</h3>
                    <span class="state-ev-badge">${st.electoralVotes} EV</span>
                </div>
                <div class="state-poll-bar">
                    <div class="state-poll-${this.getPlayerColorClass()}" style="width:${playerPct}%">${pName} ${playerPct}%</div>
                    <div class="state-poll-${this.getOpponentColorClass()}" style="width:${oppPct}%">${oName} ${oppPct}%</div>
                </div>
                <div class="state-info-grid">
                    <div class="state-info-item">
                        <div class="info-label">Partisan Lean</div>
                        <div>${st.partisanLean > 0 ? 'R+' + st.partisanLean : st.partisanLean < 0 ? 'D+' + Math.abs(st.partisanLean) : 'Even'}</div>
                    </div>
                    <div class="state-info-item">
                        <div class="info-label">Swing Volatility</div>
                        <div>${st.swingVolatility}/100</div>
                    </div>
                    <div class="state-info-item">
                        <div class="info-label">Ad Cost</div>
                        <div>${st.adCostMultiplier}x market rate</div>
                    </div>
                    <div class="state-info-item">
                        <div class="info-label">Key Metro</div>
                        <div>${st.keyCity}</div>
                    </div>
                    <div class="state-info-item">
                        <div class="info-label">Composition</div>
                        <div>Urban ${st.composition.urban}% / Sub ${st.composition.suburban}% / Rural ${st.composition.rural}%</div>
                    </div>
                    <div class="state-info-item">
                        <div class="info-label">Education</div>
                        <div>College ${st.educationSplit.college}% / Non-College ${st.educationSplit.nonCollege}%</div>
                    </div>
                    <div class="state-info-item">
                        <div class="info-label">Top Issues</div>
                        <div>${topIssues.map(([k, v]) => `${this.formatIssue(k)} (${v})`).join(', ')}</div>
                    </div>
                    <div class="state-info-item">
                        <div class="info-label">Your Visits</div>
                        <div>${gs.visitedStates[stateId] || 0} visits</div>
                    </div>
                    ${gs.earlyVote && gs.earlyVote[stateId] && gs.earlyVote[stateId].pctBanked > 0 ? `
                    <div class="state-info-item">
                        <div class="info-label">Early Vote</div>
                        <div>🗳️ ${Math.round(gs.earlyVote[stateId].pctBanked)}% banked (locked in)</div>
                    </div>` : ''}
                    ${ticketFactors.length ? `
                    <div class="state-info-item state-ticket-factor">
                        <div class="info-label">Ticket Factors</div>
                        <div>${ticketFactors.join(' ')}</div>
                    </div>` : ''}
                    ${gs.platform ? (() => {
                        const fitGap = window.GameEngine.computePlatformFit(gs.platform, st) -
                                       window.GameEngine.computePlatformFit(gs.opponentPlatform, st);
                        const drift = fitGap * window.GameConstants.PLATFORM.DRIFT_MAX * 2;
                        const verdict = drift > 0.03 ? 'Good' : drift < -0.03 ? 'Poor' : 'Even';
                        return `
                    <div class="state-info-item">
                        <div class="info-label">Platform Fit</div>
                        <div>${verdict} (${drift >= 0 ? '+' : ''}${drift.toFixed(2)}/wk)</div>
                    </div>`;
                    })() : ''}
                    ${gs.stateMovementReasons && gs.stateMovementReasons[stateId] && gs.stateMovementReasons[stateId].length ? `
                    <div class="state-info-item state-ticket-factor">
                        <div class="info-label">Why This State Moved</div>
                        <div>${gs.stateMovementReasons[stateId].slice(-3).reverse().map(x => `W${x.week}: ${x.reason}`).join('<br>')}</div>
                    </div>` : ''}
                </div>
                <div class="mt-1 btn-group">
                    <button class="btn btn-sm btn-primary" onclick="GameUI.quickVisit('${stateId}')">Visit Now ($80K)</button>
                    <button class="btn btn-sm" onclick="GameUI.quickAd('${stateId}')">Buy Ads ($100K–$5M)</button>
                </div>
            </div>`;
        if (focus) {
            area.focus({ preventScroll:true });
            area.scrollIntoView({ block:'nearest',behavior:'instant' });
        }
    },

    formatIssue(key) {
        const map = { economy: 'Economy', immigration: 'Immigration', abortion: 'Abortion', crime: 'Crime', cultureWar: 'Culture', labor: 'Labor', energy: 'Energy', healthcare: 'Health', education: 'Education', gunPolicy: 'Guns' };
        return map[key] || key;
    },

    quickVisit(stateId) {
        const gs = window.GameEngine.state;
        if (gs.finances.cashOnHand < 80000) {
            this.showToast('Not enough cash for travel!', 'error');
            return;
        }
        const visit = window.GameEngine.applyCampaignVisit(stateId);
        if (!visit.ok) { this.showToast(visit.reason, 'error'); return; }
        const st = window.StateData.find(s => s.id === stateId);
        this.showToast(`Campaigned in ${st ? st.name : stateId}!`, 'success');
        this.updateTopBar();
        this.renderCenterContent();
    },

    quickAd(stateId) {
        this.showAdBuyModal(stateId);
    },

    // ═══════════════════════════════════════════════
    // EVENTS TAB
    // ═══════════════════════════════════════════════
    renderEventsTab(container) {
        if (this.weeklyEvents.length === 0) {
            container.innerHTML = `<div class="text-center text-muted" style="padding:3rem;">
                <h3>No active events</h3>
                <p>Events will appear here as the campaign progresses. Advance the week to see what unfolds.</p>
            </div>`;
            return;
        }

        const optional = this.weeklyEvents.filter(event => !event.isAccountability).length;
        container.innerHTML = (optional ? `<p><button type="button" class="btn btn-sm" onclick="GameUI.dismissOptionalCampaignEvents()">Dismiss ${optional} optional ${optional === 1 ? 'event' : 'events'}</button></p>` : '') + this.weeklyEvents.map(evt => `
            <div class="event-card ${evt.isBreakingNews ? 'breaking' : ''}">
                <div class="event-category">${evt.category.replace('_', ' ')}</div>
                <div class="event-title">${evt.title}</div>
                <div class="event-description">${evt.description}</div>
                <div class="event-choices">
                    ${evt.choices.map((ch, i) => `
                        <button class="event-choice" onclick="GameUI.handleEventChoice('${evt.id}', ${i})">
                            ${ch.text}
                            <span class="choice-risk risk-${ch.riskLevel}">${ch.riskLevel}</span>
                        </button>
                    `).join('')}
                </div>
            </div>
        `).join('');
    },

    handleEventChoice(eventId, choiceIdx) {
        const evt = this.weeklyEvents.find(e => e.id === eventId);
        if (!evt?.choices[choiceIdx]) return;

        window.GameEngine.applyEventChoice(eventId, choiceIdx, this.weeklyEvents);
        const choice = evt.choices[choiceIdx];

        // Show outcome
        this.showToast(choice.outcomeText, choice.riskLevel === 'safe' ? 'success' : choice.riskLevel === 'risky' || choice.riskLevel === 'desperate' ? 'warning' : 'info');

        // Remove handled event
        this.weeklyEvents = this.weeklyEvents.filter(e => e.id !== eventId);
        this.renderCenterContent();
        this.updateTopBar();
        this.autoSave();
    },

    dismissOptionalCampaignEvents() {
        for (const event of this.weeklyEvents.filter(entry => !entry.isAccountability)) {
            window.CareerSystem.record('campaign_event_dismissed', { eventId: event.id });
        }
        this.weeklyEvents = this.weeklyEvents.filter(event => event.isAccountability);
        this.renderCenterContent();
        this.autoSave();
    },

    // ═══════════════════════════════════════════════
    // STATS TAB
    // ═══════════════════════════════════════════════
    renderStatsTab(container) {
        const gs = window.GameEngine.state;
        const c = gs.campaign;
        const f = gs.finances;
        const barClass = this.getPlayerColorClass();

        container.innerHTML = `
            <button type="button" class="btn btn-sm career-record-open" onclick="GameUI.openCareerRecord()">Career record</button>
            ${gs.isIncumbentRun ? this.renderAccountabilityDocket(gs.accountability?.docket,true) : ''}
            <div class="week-summary">
                <h3>📊 Campaign Dashboard — ${gs.playerCandidate.name}</h3>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
                    <div>
                        <h4 style="font-size:0.85rem;color:var(--text-secondary);margin-bottom:8px;">Performance</h4>
                        ${this.createStatBar('Approval', Math.round(c.approval), barClass)}
                        ${this.createStatBar('Enthusiasm', Math.round(c.enthusiasm), barClass)}
                        ${this.createStatBar('Media Score', Math.round(c.mediaScore), barClass)}
                        ${this.createStatBar('Online', Math.round(c.onlineInfluence), barClass)}
                        ${this.createStatBar('Persuadables', Math.round(c.persuadableSupport), barClass)}
                        ${this.createStatBar('Base Turnout', Math.round(c.baseTurnout), barClass)}
                    </div>
                    <div>
                        <h4 style="font-size:0.85rem;color:var(--text-secondary);margin-bottom:8px;">Operations</h4>
                        ${this.createStatBar('Ground Game', Math.round(c.groundGame), 'green')}
                        ${this.createStatBar('Debate Skill', Math.round(c.debateSkill), 'green')}
                        ${this.createStatBar('Donor Conf.', Math.round(c.donorConfidence), 'yellow')}
                        ${this.createStatBar('Surrogates', Math.round(c.surrogateStrength), 'green')}
                        ${this.createStatBar('Scandal Risk', Math.round(c.scandalVulnerability), 'red')}
                        ${this.createStatBar('Momentum', Math.round(Math.max(0, c.momentum + 50)), barClass)}
                    </div>
                </div>
            </div>
            <div class="week-summary">
                <h3>💰 Financial Report</h3>
                <div class="week-summary-stats">
                    <div class="ws-stat"><span>Cash on Hand</span><span class="ws-change positive">$${this.formatMoney(f.cashOnHand)}</span></div>
                    <div class="ws-stat"><span>Total Raised</span><span class="ws-change">$${this.formatMoney(f.totalRaised)}</span></div>
                    <div class="ws-stat"><span>Total Spent</span><span class="ws-change negative">$${this.formatMoney(f.totalSpent)}</span></div>
                    <div class="ws-stat"><span>Weekly Small Dollar</span><span class="ws-change">$${this.formatMoney(f.weeklySmallDollar)}/wk</span></div>
                    <div class="ws-stat"><span>Weekly High Dollar</span><span class="ws-change">$${this.formatMoney(f.weeklyHighDollar)}/wk</span></div>
                    <div class="ws-stat"><span>Burn Rate</span><span class="ws-change negative">$${this.formatMoney(f.burnRate)}/wk</span></div>
                    <div class="ws-stat"><span>Super PAC</span><span class="ws-change">${f.superPACSupport > 0 ? '$' + this.formatMoney(f.superPACSupport) : 'None'}</span></div>
                </div>
            </div>`;
    },

    // ═══════════════════════════════════════════════
    // HISTORY TAB
    // ═══════════════════════════════════════════════
    renderHistoryTab(container) {
        const gs = window.GameEngine.state;
        if (gs.weekHistory.length === 0) {
            container.innerHTML = '<div class="text-center text-muted" style="padding:3rem;"><p>No history yet. Advance the campaign!</p></div>';
            return;
        }
        const recent = gs.weekHistory.slice(-10).reverse();
        container.innerHTML = recent.map(wh => `
            <div class="week-summary" style="margin-bottom:8px;">
                <h3>Week ${wh.week} — ${wh.phase}</h3>
                ${wh.events.length > 0 ? `<div style="font-size:0.85rem;margin-bottom:4px;">Events: ${wh.events.map(e => e.title).join(', ')}</div>` : ''}
                ${wh.opponentActions.length > 0 ? `<div style="font-size:0.8rem;color:var(--text-secondary);">Opponent: ${wh.opponentActions.join(' | ')}</div>` : ''}
                ${wh.newsHeadlines.length > 0 ? `<div style="font-size:0.8rem;color:var(--accent-red);margin-top:4px;">${wh.newsHeadlines.join(' | ')}</div>` : ''}
            </div>
        `).join('');
    },

    // ═══════════════════════════════════════════════
    // INTEL PANEL (Right)
    // ═══════════════════════════════════════════════
    renderIntelPanel() {
        const panel = document.getElementById('game-right-panel');
        const gs = window.GameEngine.state;
        const polling = window.GameEngine.getObservedPolling();

        // Battleground polling cards
        const battlegrounds = window.StateData.filter(state => state.isBattleground && polling[state.id])
            .sort((a, b) => {
                const pa = polling[a.id];
                const pb = polling[b.id];
                return Math.abs(pa.player-pa.opponent) - Math.abs(pb.player-pb.opponent);
            });

        const pollsters = window.GameConstants.POLLSTERS;
        const isPlayerRep = gs.playerParty === 'republican';

        const pollCardsHTML = battlegrounds.slice(0, 8).map((st, stIdx) => {
            const poll = polling[st.id];
            if (!poll) return '';
            const published = window.CampaignDepth ? window.CampaignDepth.getPoll(st.id) : null;
            const shownPlayer = published ? published.player : poll.player;
            const shownOpponent = published ? published.opponent : poll.opponent;
            const total = shownPlayer + shownOpponent;
            const pPct = (shownPlayer / total * 100).toFixed(0);
            const oPct = (shownOpponent / total * 100).toFixed(0);
            const trendIcon = poll.trend > 0.5 ? '<span class="poll-trend up">▲</span>' : poll.trend < -0.5 ? '<span class="poll-trend down">▼</span>' : '';

            // 3-week rolling polling average with margin of error
            const history = (gs.pollHistory && gs.pollHistory[st.id]) || [];
            const recent = history.slice(-3);
            const avgMargin = published ? published.margin : recent.length
                ? recent.reduce((a, h) => a + (h.player - h.opponent), 0) / recent.length
                : poll.player - poll.opponent;
            const moe = published ? published.moe : 2.5 + (st.swingVolatility || 30) / 60;
            const tooClose = Math.abs(avgMargin) < moe;

            // Sparkline of the polling margin over recorded weeks
            let sparkHTML = '';
            if (history.length >= 2) {
                const margins = history.map(h => h.player - h.opponent);
                const maxAbs = Math.max(3, ...margins.map(Math.abs));
                const pts = margins.map((m, i) => {
                    const x = (i / (margins.length - 1)) * 100;
                    const y = 10 - (m / maxAbs) * 8;
                    return `${x.toFixed(1)},${y.toFixed(1)}`;
                }).join(' ');
                sparkHTML = `
                    <svg class="poll-sparkline" viewBox="0 0 100 20" preserveAspectRatio="none">
                        <line x1="0" y1="10" x2="100" y2="10" stroke="rgba(255,255,255,0.15)" stroke-width="0.5" stroke-dasharray="2,2"/>
                        <polyline points="${pts}" fill="none" stroke="${avgMargin >= 0 ? this.getPlayerColorVar() : this.getOpponentColorVar()}" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
                    </svg>`;
            }

            // Rotating "latest poll" from a fictional pollster with a house effect
            const pollster = pollsters[(gs.week + stIdx) % pollsters.length];
            const houseShift = isPlayerRep ? pollster.house : -pollster.house;
            const jitter = ((gs.week * 7 + stIdx * 13) % 5 - 2) * 0.4;
            const shown = published ? Math.round(published.margin * 10) / 10 : Math.round((poll.player - poll.opponent + houseShift + jitter) * 10) / 10;
            const pLast = gs.playerCandidate.name.split(' ').pop();
            const oLast = gs.opponentCandidate.name.split(' ').pop();
            const pollsterLine = `${pollster.name.toUpperCase()}: ${shown >= 0 ? pLast : oLast} +${Math.abs(shown).toFixed(1)} (±${(published?.moe??pollster.moe).toFixed(1)})`;

            // Early vote banked share
            const ev = gs.earlyVote && gs.earlyVote[st.id];
            const evChip = ev && ev.pctBanked > 0
                ? `<span class="early-vote-chip">🗳️ ${Math.round(ev.pctBanked)}% BANKED</span>` : '';

            return `
                <button type="button" class="poll-card map-list-card ${tooClose ? 'too-close' : ''}" aria-label="Open ${st.name} dossier" onclick="GameUI.openCampaignState('${st.id}')">
                    <span class="poll-card-header">
                        <span class="poll-card-state">${st.id} <span class="poll-card-state-name">${st.name}</span> ${trendIcon}</span>
                        <span class="poll-card-ev">${st.electoralVotes} EV</span>
                    </span>
                    <span class="poll-mini-bar" aria-hidden="true">
                        <span class="poll-mini-${this.getPlayerColorClass()}" style="width:${pPct}%"></span>
                        <span class="poll-mini-${this.getOpponentColorClass()}" style="width:${oPct}%"></span>
                    </span>
                    <span class="poll-card-numbers">
                        <span class="text-${this.getPlayerColorClass()}">${Math.round(shownPlayer * 10) / 10}%</span>
                        <span class="poll-avg-label">${tooClose ? 'TOO CLOSE TO CALL' : `AVG ${avgMargin >= 0 ? '+' : ''}${avgMargin.toFixed(1)} ±${moe.toFixed(1)}`}</span>
                        <span class="text-${this.getOpponentColorClass()}">${Math.round(shownOpponent * 10) / 10}%</span>
                    </span>
                    ${sparkHTML}
                    <span class="poll-pollster-line">${pollsterLine} ${evChip}</span>
                </button>`;
        }).join('');

        // Recent news
        const recentNews = gs.newsHistory.slice(-5).reverse();
        const newsHTML = recentNews.length > 0
            ? recentNews.map(h => `<div class="intel-feed-item">${h}</div>`).join('')
            : '<div class="text-muted" style="font-size:0.8rem;">No news yet</div>';

        // Scandal tracker
        const scandalLevel = gs.campaign.scandalVulnerability;
        const scandalClass = scandalLevel > 70 ? 'severity-critical' : scandalLevel > 50 ? 'severity-high' : scandalLevel > 30 ? 'severity-medium' : 'severity-low';

        panel.innerHTML = `
            ${this.buildPrimaryScoreboard(gs)}
            <div class="panel-section intel-section">
                <div class="panel-section-title">Battleground Watch</div>
                <div class="intel-section-copy">Closest states first. Tap any card to focus the map.</div>
                ${pollCardsHTML}
            </div>
            <div class="panel-section intel-section">
                <div class="panel-section-title">Latest Intel</div>
                ${newsHTML}
            </div>
            <div class="panel-section intel-section">
                <div class="panel-section-title">Risk Monitor</div>
                <div class="intel-risk-card">
                    <span class="scandal-severity ${scandalClass}"></span>
                    <div>
                        <div class="intel-risk-value">Vulnerability ${Math.round(scandalLevel)}/100</div>
                        <div class="intel-risk-copy">${scandalLevel > 60 ? 'High exposure to opposition and media attacks.' : 'Exposure is manageable if messaging stays disciplined.'}</div>
                    </div>
                </div>
                ${(gs.activeScandals || []).map(sc => `
                    <div class="scandal-story ${sc.target === 'opponent' ? 'opponent-story' : ''}">
                        <div class="scandal-story-head">
                            <span>${sc.target === 'opponent' ? '🎯 ' : ''}${sc.title}</span>
                            <span class="scandal-flames">${'🔥'.repeat(Math.max(1, sc.severity))}</span>
                        </div>
                        <div class="scandal-story-meta">${sc.target === 'opponent' ? 'THEIR PROBLEM · ' : ''}${sc.stage}${sc.lastResponse !== 'none' ? ' · response: ' + sc.lastResponse : ''}</div>
                    </div>`).join('')}
            </div>
            ${this.buildTemperatureSection(gs)}
            ${this.buildEndorsementSection(gs)}
            ${this.buildPlaybookSection(gs)}
            <div class="panel-section intel-section">
                <div class="panel-section-title">Opponent Intel</div>
                <div class="intel-opponent-name">${gs.opponentCandidate.name}</div>
                <div class="intel-opponent-vp">VP: ${gs.opponentTicket && gs.opponentTicket.vp ? gs.opponentTicket.vp.name : (gs.opponentVP ? gs.opponentVP.name : 'TBD')}</div>
                ${this.createStatBar('Approval', Math.round(gs.opponent.approval), this.getOpponentColorClass())}
                ${this.createStatBar('Enthusiasm', Math.round(gs.opponent.enthusiasm), this.getOpponentColorClass())}
                <div class="intel-cash">Cash on hand: $${this.formatMoney(gs.opponent.cash)}</div>
            </div>`;
    },

    buildEndorsementSection(gs) {
        const all = window.EventSystem.ENDORSEMENTS || [];
        const byId = id => all.find(e => e.id === id);
        const mine = (gs.endorsements || []).map(byId).filter(Boolean);
        const theirs = (gs.opponentEndorsements || []).map(byId).filter(Boolean);
        const vpName = gs.vpChoice ? (gs.vpChoice.name || gs.vpChoice) : null;

        if (!mine.length && !theirs.length && !vpName && gs.phase !== 'general') return '';

        const pLast = gs.playerCandidate.name.split(' ').pop();
        const oLast = gs.opponentCandidate.name.split(' ').pop();
        const list = (items) => items.length
            ? items.map(e => `<div class="endorsement-item">${e.icon} ${e.name}</div>`).join('')
            : '<div class="text-muted" style="font-size:0.75rem;">None yet</div>';

        return `
            <div class="panel-section">
                <div class="panel-section-title">Endorsements${vpName ? ` & Ticket` : ''}</div>
                ${vpName ? `<div class="endorsement-item" style="margin-bottom:6px;">🤝 Running mate: <strong>${vpName}</strong></div>` : ''}
                <div style="font-size:0.72rem;letter-spacing:1px;color:var(--text-muted);margin-bottom:2px;">${pLast.toUpperCase()} (${mine.length})</div>
                ${list(mine)}
                <div style="font-size:0.72rem;letter-spacing:1px;color:var(--text-muted);margin:6px 0 2px;">${oLast.toUpperCase()} (${theirs.length})</div>
                ${list(theirs)}
            </div>`;
    },

    buildPrimaryScoreboard(gs) {
        const p = gs.primary;
        if (!p || gs.phase !== 'primary') return '';
        const cfg = window.GameConstants.PRIMARY;
        const pLast = gs.playerCandidate.name.split(' ').pop();
        const nextContest = window.GameEngine.upcomingPrimaryContest();
        const allocated = p.playerDelegates + p.rivals.reduce((a, r) => a + r.delegates, 0);
        const clinchPct = (cfg.DELEGATES_TO_CLINCH / cfg.TOTAL_DELEGATES) * 100;
        const engine = window.GameEngine;
        const forecast = nextContest ? engine.primaryForecast(nextContest) : [];
        const stops = nextContest ? engine.primaryRivalItinerary().stops : [];

        const bar = [
            `<div class="delegate-fill" style="width:${(p.playerDelegates / cfg.TOTAL_DELEGATES) * 100}%;background:${gs.playerCandidate.color || 'var(--dem-blue)'};"></div>`,
            ...p.rivals.map(r => `<div class="delegate-fill" style="width:${(r.delegates / cfg.TOTAL_DELEGATES) * 100}%;background:${r.color || '#666'};opacity:0.7;"></div>`),
        ].join('');

        return `
            <div class="panel-section intel-section primary-scoreboard">
                <div class="panel-section-title">Nomination race${p.decided && !p.lostNomination ? ' · NOMINEE' : ''}</div>
                <div class="delegate-bar">
                    ${bar}
                    <div class="delegate-clinch-marker" style="left:${clinchPct}%;"></div>
                </div>
                <div class="delegate-readout">
                    <span><strong>${p.playerDelegates}</strong> ${this.escapeHtml(pLast.toUpperCase())}</span>
                    <span class="text-muted">${cfg.DELEGATES_TO_CLINCH.toLocaleString()} to clinch · ${Math.max(0, cfg.TOTAL_DELEGATES - allocated).toLocaleString()} left</span>
                </div>
                <div class="rival-chips">
                    <div class="rival-chip you"><span class="rival-name">${this.escapeHtml(pLast)} (you)</span><span class="rival-support">${Math.round(p.playerSupport)}%</span></div>
                    ${p.rivals.map(r => `
                        <div class="rival-chip ${r.droppedOut ? 'dropped' : ''}">
                            <span class="rival-name">${this.escapeHtml(r.name.split(' ').pop())}</span>
                            <span class="rival-support">${r.droppedOut ? 'Withdrawn · ' + r.delegates + ' del' : Math.round(r.support) + '% · ' + r.delegates + ' del'}</span>
                        </div>`).join('')}
                </div>
                ${nextContest ? `
                <details class="next-contest" open>
                    <summary><strong>${this.escapeHtml(nextContest.name)}</strong> · Week ${nextContest.week} · ${nextContest.delegates.toLocaleString()} delegates</summary>
                    <p class="text-muted">Estimates before this week’s rival stops and voting. Candidates need ${cfg.VIABILITY_THRESHOLD}% in a state to receive delegates there.</p>
                    <ul class="primary-forecast">
                        ${forecast.map(race => {
                            const player = race.entrants[0];
                            const closest = race.entrants.slice(1).sort((a, b) => b.share - a.share)[0];
                            return `<li><button type="button" class="btn btn-sm" onclick="GameUI.handleStateClick('${race.stateId}')">${this.escapeHtml(race.name)}</button>
                                <span>You ${player.share.toFixed(1)}% · ${player.delegates}/${race.delegates} projected delegates</span>
                                ${closest ? `<small>${this.escapeHtml(closest.name)} ${closest.share.toFixed(1)}%${race.planned.length ? ` · ${race.planned.length} rival ${race.planned.length === 1 ? 'stop' : 'stops'} planned` : ''}</small>` : ''}
                            </li>`;
                        }).join('')}
                    </ul>
                    ${stops.length ? `<details><summary>Rival itineraries</summary><ul>${stops.map(stop => `<li>${this.escapeHtml(stop.name)} · ${this.escapeHtml(stop.stateName)}</li>`).join('')}</ul></details>` : ''}
                </details>
                <details><summary>Remaining contest calendar</summary><ul>${window.GameConstants.PRIMARY_CALENDAR.filter(contest => contest.week >= gs.week).map(contest =>
                    `<li>Week ${contest.week} · ${this.escapeHtml(contest.name)} · ${contest.delegates.toLocaleString()} delegates</li>`).join('')}</ul></details>` : ''}
                ${p.contestHistory.length ? `<details><summary>Past contest results</summary><ul>${p.contestHistory.map(contest =>
                    `<li><button type="button" class="btn btn-sm" onclick="GameUI.showSavedPrimaryResult(${contest.week})">${this.escapeHtml(contest.name)}</button></li>`).join('')}</ul></details>` : ''}
            </div>`;
    },

    buildPlaybookSection(gs) {
        const pb = gs.opponentPlaybook;
        if (!pb || !pb.targets || !pb.targets.length) return '';
        const oLast = gs.opponentCandidate.name.split(' ').pop().toUpperCase();
        const postureCopy = {
            offense: { label: `${oLast} ON OFFENSE`, cls: 'playbook-offense', note: 'Attacking your narrowest holds with negative ads.' },
            defense: { label: `${oLast} PLAYING DEFENSE`, cls: 'playbook-defense', note: 'Shoring up their own vulnerable states.' },
            balanced: { label: `${oLast} PROBING THE MAP`, cls: 'playbook-balanced', note: 'Working the closest battlegrounds with contrast messaging.' },
            improvising: { label: `${oLast} IMPROVISING`, cls: 'playbook-balanced', note: 'No clear pattern detected.' },
        };
        const p = postureCopy[pb.posture] || postureCopy.balanced;
        return `
            <div class="panel-section intel-section">
                <div class="panel-section-title">Opponent Playbook</div>
                <div class="playbook-posture ${p.cls}">${p.label}</div>
                <div class="playbook-note">${p.note}</div>
                <div class="playbook-targets">
                    ${pb.targets.map(id => {
                        const st = window.StateData.find(s => s.id === id);
                        return st ? `<button type="button" class="playbook-target" onclick="GameUI.openCampaignState('${id}')">⊕ ${st.name}</button>` : '';
                    }).join('')}
                </div>
            </div>`;
    },

    buildTemperatureSection(gs) {
        const anger = Math.round(gs.publicAnger || 0);
        const level = window.GameEngine.getAngerLevel();
        const t = window.GameConstants.ANGER.THRESHOLDS;
        const levelClass = level === 'SEVERE' ? 'temp-severe' : level === 'HIGH' ? 'temp-high' : level === 'ELEVATED' ? 'temp-elevated' : 'temp-low';
        const advisory = anger >= t.HIGH
            ? `<div class="temp-advisory">⚠ Secret Service advises increased protection.${gs.securityDetail ? ' <strong>Detail active.</strong>' : ''}</div>`
            : (gs.securityDetail ? '<div class="temp-advisory">🛡 Security detail active.</div>' : '');
        const hospital = gs.hospitalized > 0
            ? `<div class="temp-advisory temp-hospital">✚ Candidate recovering — ${gs.hospitalized} week${gs.hospitalized > 1 ? 's' : ''} of limited campaigning.</div>`
            : '';
        return `
            <div class="panel-section intel-section">
                <div class="panel-section-title">National Temperature</div>
                <div class="temp-meter">
                    <div class="temp-needle" style="left:${Math.max(0, Math.min(100, anger))}%;"></div>
                </div>
                <div class="temp-readout">
                    <span class="temp-badge ${levelClass}">${level}</span>
                    <span class="temp-value">${anger}/100 public anger</span>
                </div>
                ${advisory}
                ${hospital}
            </div>`;
    },

    // ═══════════════════════════════════════════════
    // WEEKLY TURN FLOW
    // ═══════════════════════════════════════════════
    handleEndWeek() {
        const gs = window.GameEngine.state;
        if(gs.interviews?.active) {
            this._interviewVenue=window.InterviewSystem.getVenues(gs.playerParty).find(v=>v.id===gs.interviews.active.venueId);
            this._interviewQ=gs.interviews.active.answers.length;
            if(this._interviewQ<gs.interviews.active.questions.length) this.renderInterviewQuestion(); else this.finishInterview();
            return;
        }
        if (this.weeklyEvents.length) {
            this.activeTab = 'events';
            if (this.isMobile) this.switchMobileTab('events');
            this.renderGameScreen();
            this.showToast(this.weeklyEvents.some(event => event.isAccountability)
                ? 'Answer your outstanding record questions.'
                : 'Resolve or dismiss the remaining events.', 'info');
            return;
        }
        if (gs.concurrentCampaign && gs.countryMonthDue) {
            this.openGoverning();
            this.showToast('Resolve the monthly governing brief before another campaign week.','info');
            return;
        }
        if (gs.week > gs.totalWeeks) {
            this.startElectionNight();
            return;
        }
        const narrative=window.NarrativeDirector?.next(gs);
        if(narrative && narrative.phase!=='presidency') {this.showNarrative(narrative);return;}

        // Check for VP pick (week 24-26, general phase)
        if (gs.phase === 'general' && !gs.vpPicked && gs.week >= 24 && gs.week <= 26) {
            this.showVPPickModal();
            return; // VP pick must happen before advancing
        }

        // Check for convention (week 20-22)
        if (gs.phase === 'general' && !gs.conventionDone && gs.week >= 20 && gs.week <= 22) {
            const result = window.GameEngine.processConvention();
            this.showToast(result.message || 'Convention bounce!', 'success');
        }

        // Process the week
        const result = window.GameEngine.processWeek({
            strategy: gs.campaignPosture || 'positive',
            eventChoices: this.pendingEventChoices,
        });

        // Store events for display
        this.weeklyEvents = result.events;
        this.pendingEventChoices = {};
        this._pendingWeek=result;
        if (gs.concurrentCampaign) {
            const date=window.Simulation.campaignDate(gs);
            const target=(date.getUTCFullYear()-2029)*12+date.getUTCMonth()+1;
            gs.countryMonthDue=target>gs.presidency.month;
        }

        // Auto-save after each week
        this.autoSave();

        // Update ticker with new headlines
        if (result.summary.newsHeadlines.length > 0) {
            this.updateTicker(result.summary.newsHeadlines);
        }

        // The rest of the week's flow, run either directly or after an
        // assassination-attempt interstitial resolves
        const continueWeek = () => this.finishProcessedWeek(result);

        if (result.assassinationEvent) {
            this.showAssassinationAttempt(result.assassinationEvent, continueWeek);
            return;
        }
        continueWeek();
    },

    finishProcessedWeek(result) {
            const gs = window.GameEngine.state;
            this._pendingWeek=null;
            // Losing the nomination ends the run before any general election
            if (result.gameOver === 'lostNomination') {
                this.showPrimaryDefeat();
                this.autoSave();
                return;
            }

            // Primary contest results night
            if (result.primaryResult) {
                this.showContestResults(result.primaryResult);
            }

            // Check for debate
            if (result.isDebateWeek) {
                this.showToast('DEBATE NIGHT! Prepare yourself.', 'info');
                this.closeModal();
                this.startDebate();
                return;
            }

            // Check for game over (normal end of race)
            if (result.gameOver && !this.weeklyEvents.length && !gs.countryMonthDue) {
                this.startElectionNight();
                return;
            }

            // Show events if any
            this.showScreen('game');
            if (this.weeklyEvents.length > 0) {
                this.activeTab = 'events';
                if (this.isMobile) this.switchMobileTab('events');
                this.showToast(`Week ${gs.week - 1} complete. ${this.weeklyEvents.length} event(s) need your response!`, 'info');
            } else {
                this.showToast(`Week ${gs.week - 1} complete.`, 'info');
            }

            // Refresh everything
            this.renderGameScreen();
            this.autoSave();
    },

    resumeProcessedWeek(result) {
        const resume=()=>this.finishProcessedWeek(result);
        if(result.assassinationEvent) this.showAssassinationAttempt(result.assassinationEvent,resume);
        else resume();
    },

    showSavedPrimaryResult(week) {
        const contest = window.GameEngine.state.primary?.contestHistory.find(result => result.week === week);
        if (contest) this.showContestResults(contest);
    },

    showContestResults(cr) {
        const stateResults = cr.stateResults || [];
        const html = `
            <div style="text-align:center;">
                <div style="font-size:0.7rem;letter-spacing:2px;color:var(--text-muted);margin-bottom:4px;">PRIMARY NIGHT — WEEK ${cr.week}</div>
                <h3 style="margin-bottom:2px;">${this.escapeHtml(cr.name)}</h3>
                <div class="text-muted" style="font-size:0.8rem;margin-bottom:12px;">${cr.delegates} delegates at stake</div>
                <div style="display:flex;flex-direction:column;gap:6px;max-width:420px;margin:0 auto 12px;">
                    ${cr.results.map((r, i) => `
                        <div class="contest-result-row ${i === 0 ? 'winner' : ''} ${r.isPlayer ? 'you' : ''}">
                            <span>${i === 0 ? '🏆 ' : ''}${this.escapeHtml(r.name)}${r.isPlayer ? ' (you)' : ''}</span>
                            <span style="font-family:var(--font-mono);">${r.pct}% · <strong>${r.delegates}</strong> del</span>
                        </div>`).join('')}
                </div>
                ${stateResults.length ? `<details><summary>State-by-state delegates</summary>
                    ${stateResults.map(race => `<details><summary>${this.escapeHtml(window.StateData.find(state => state.id === race.stateId)?.name || race.stateId)} · ${race.delegates} delegates</summary>
                        <ul>${race.results.map(row => `<li>${this.escapeHtml(row.name)} · ${row.pct.toFixed(1)}% · ${row.delegates} delegates${row.viable === false ? ' (below viability threshold)' : ''}</li>`).join('')}</ul>
                    </details>`).join('')}
                </details>` : ''}
                ${this.renderPrimaryConvention(cr.convention)}
                <button class="btn btn-primary" onclick="GameUI.closeModal()">${cr.playerWon ? 'VICTORY SPEECH →' : 'BACK TO WORK →'}</button>
            </div>`;
        this.showModal(cr.playerWon ? '🎉 You won the night' : 'A tough night', html);
    },

    renderPrimaryConvention(convention) {
        if (!convention) return '';
        return `<section class="en-retro">
            <h3>Convention runoff</h3>
            <p>${this.escapeHtml(convention.nominee)} won ${convention.tied ? 'on a simulated tiebreak' : 'after delegate transfers'}.</p>
            <ul>${convention.finalists.map(finalist => `<li>${this.escapeHtml(finalist.name)} · ${finalist.delegates.toLocaleString()} before transfers → ${finalist.final.toLocaleString()} final</li>`).join('')}</ul>
            ${convention.transfers.map(transfer => `<p>${this.escapeHtml(transfer.source)}'s delegates · ${transfer.votes.map(vote => `${this.escapeHtml(vote.name)} ${vote.delegates.toLocaleString()}`).join(' · ')}</p>`).join('')}
        </section>`;
    },

    showPrimaryDefeat() {
        const gs = window.GameEngine.state;
        this.showScreen('election-night');
        const container = document.getElementById('election-night-content');
        const p = gs.primary;
        const winner = p.rivals.find(rival => rival.id === p.nominee?.id)
            || p.rivals.slice().sort((a, b) => b.delegates - a.delegates)[0];

        container.innerHTML = `
            <div class="tragedy-screen">
                <div class="tragedy-candle">🥀</div>
                <h1 class="tragedy-title">The Nomination Slips Away</h1>
                <p class="tragedy-name">${this.escapeHtml(gs.playerCandidate.name)}</p>
                <p class="tragedy-copy">${winner ? this.escapeHtml(winner.name) + ' won the nomination and will represent your party in November.' : 'Another candidate won the nomination.'}</p>
                <div class="en-retro">
                    <div class="en-retro-title">THE PRIMARY THAT WAS</div>
                    <div class="en-retro-grid">
                        <div class="en-retro-item"><div class="retro-val">${p.playerDelegates}</div><div class="retro-label">Your Delegates</div></div>
                        <div class="en-retro-item"><div class="retro-val">${winner ? winner.delegates : '—'}</div><div class="retro-label">${winner ? this.escapeHtml(winner.name.split(' ').pop()) : 'Rival'}</div></div>
                        <div class="en-retro-item"><div class="retro-val">${p.contestHistory.filter(c => c.playerWon).length}/${p.contestHistory.length}</div><div class="retro-label">Contests Won</div></div>
                        <div class="en-retro-item"><div class="retro-val">$${this.formatMoney(gs.finances.totalRaised)}</div><div class="retro-label">Total Raised</div></div>
                    </div>
                </div>
                ${this.renderPrimaryConvention(p.convention)}
                <div class="mt-2 btn-group" style="justify-content:center;">
                    <button class="btn btn-primary btn-lg" onclick="GameUI.startNewGame()">RUN AGAIN</button>
                    <button class="btn btn-lg" onclick="GameUI.showScreen('title')">MAIN MENU</button>
                </div>
            </div>`;
        this.updateTicker([
            `${gs.playerCandidate.name.split(' ').pop().toUpperCase()} CAMPAIGN SUSPENDS AFTER DELEGATE MATH TURNS FATAL`,
            winner ? `${winner.name.toUpperCase()} MARCHES TOWARD THE NOMINATION` : 'THE PRIMARY RACE MOVES ON',
        ]);
    },

    showAssassinationAttempt(evt, onContinue) {
        this.showScreen('debate'); // reuse the full-screen broadcast stage container
        const stage = document.getElementById('debate-stage');
        const last = evt.candidateName.split(' ').pop();

        // Phase 1: breaking-news alert
        stage.innerHTML = `
            <div class="incident-broadcast">
                <div class="broadcast-header">
                    <div class="network-bug">GNN <span class="bug-divider">|</span> BREAKING NEWS</div>
                    <div class="broadcast-title">SPECIAL REPORT</div>
                    <div class="live-indicator"><span class="live-dot"></span>LIVE</div>
                </div>
                <div class="incident-alert">
                    <div class="incident-alert-flash">SHOTS FIRED AT CAMPAIGN EVENT</div>
                    <div class="incident-alert-sub">Reports of gunfire at a ${last} rally. Details are still coming in…</div>
                </div>
            </div>`;

        setTimeout(() => {
            if (evt.survived) {
                stage.innerHTML = `
                    <div class="incident-broadcast">
                        <div class="broadcast-header">
                            <div class="network-bug">GNN <span class="bug-divider">|</span> BREAKING NEWS</div>
                            <div class="broadcast-title">SPECIAL REPORT</div>
                            <div class="live-indicator"><span class="live-dot"></span>LIVE</div>
                        </div>
                        <div class="incident-outcome survived">
                            <div class="incident-icon">🇺🇸</div>
                            <h2>${last.toUpperCase()} STABLE — A NATION RALLIES</h2>
                            <p class="incident-copy">${evt.candidateName} was rushed to the hospital and is in stable condition. ${evt.hadSecurity ? 'The security detail is credited with the fast response.' : 'Aides say no enhanced security detail was on site.'} Across the country, a shaken electorate is rallying to the campaign.</p>
                            <div class="incident-effects">
                                <div class="incident-effect">Approval <strong>+6</strong></div>
                                <div class="incident-effect">Enthusiasm <strong>+8</strong></div>
                                <div class="incident-effect">Momentum <strong>+15</strong></div>
                                <div class="incident-effect">Polling <strong>+1.5 nationwide</strong></div>
                            </div>
                            <p class="incident-note">The candidate will campaign at reduced capacity while recovering.</p>
                            <button class="btn btn-primary btn-lg mt-2" id="incident-continue">CONTINUE THE CAMPAIGN →</button>
                        </div>
                    </div>`;
                document.getElementById('incident-continue').onclick = () => {
                    this.showScreen('game');
                    onContinue();
                };
            } else {
                this.showAssassinationTragedy(evt);
            }
        }, 2600);
    },

    showAssassinationTragedy(evt) {
        const gs = window.GameEngine.state;
        this.showScreen('election-night');
        const container = document.getElementById('election-night-content');
        const debatesWon = (gs.debateHistory || []).filter(d => d.winner === 'player').length;
        const debatesTotal = (gs.debateHistory || []).length;

        container.innerHTML = `
            <div class="tragedy-screen">
                <div class="tragedy-candle">🕯️</div>
                <h1 class="tragedy-title">In Memoriam</h1>
                <p class="tragedy-name">${evt.candidateName}</p>
                <p class="tragedy-copy">The campaign of ${evt.candidateName} ended today. A nation mourns a life cut short on the trail. The race goes on without them.</p>
                <div class="en-retro">
                    <div class="en-retro-title">THE CAMPAIGN THAT WAS</div>
                    <div class="en-retro-grid">
                        <div class="en-retro-item"><div class="retro-val">Week ${gs.week - 1}</div><div class="retro-label">Reached</div></div>
                        <div class="en-retro-item"><div class="retro-val">${debatesWon}/${debatesTotal}</div><div class="retro-label">Debates Won</div></div>
                        <div class="en-retro-item"><div class="retro-val">${(gs.endorsements || []).length}</div><div class="retro-label">Endorsements</div></div>
                        <div class="en-retro-item"><div class="retro-val">$${this.formatMoney(gs.finances.totalRaised)}</div><div class="retro-label">Total Raised</div></div>
                    </div>
                </div>
                <div class="mt-2 btn-group" style="justify-content:center;">
                    <button class="btn btn-primary btn-lg" onclick="GameUI.startNewGame()">PLAY AGAIN</button>
                    <button class="btn btn-lg" onclick="GameUI.showScreen('title')">MAIN MENU</button>
                </div>
            </div>`;
        this.updateTicker([
            `THE NATION MOURNS ${evt.candidateName.toUpperCase()}`,
            `A CAMPAIGN, AND A LIFE, CUT SHORT`,
        ]);
    },

    startFundraisingBlitz() {
        this.showModal('Fundraising Blitz', `
            <div style="text-align:center;padding:1rem;">
                <div style="font-size:3rem;margin-bottom:1rem;">💰</div>
                <h3 style="margin-bottom:0.5rem;">Dedicate Your Entire Week to Fundraising</h3>
                <p class="text-muted" style="margin-bottom:1.5rem;">Cancel all campaign events and go all-in on the phones, dinners, and donor meetings. You'll raise <strong>$1.5M - $3.5M</strong> depending on donor confidence, but your momentum and enthusiasm will take a hit.</p>
                <div style="background:var(--bg-card);border:1px solid var(--border-color);border-radius:var(--radius-sm);padding:12px;margin-bottom:1.5rem;text-align:left;">
                    <div style="font-size:0.8rem;color:var(--text-secondary);margin-bottom:4px;">Trade-offs:</div>
                    <div style="font-size:0.85rem;color:var(--accent-green);">+ $1.5M - $3.5M raised</div>
                    <div style="font-size:0.85rem;color:var(--accent-green);">+ Donor Confidence +5</div>
                    <div style="font-size:0.85rem;color:var(--accent-red);">- Enthusiasm -2 (neglecting the base)</div>
                    <div style="font-size:0.85rem;color:var(--accent-red);">- Momentum -3 (off the trail)</div>
                    <div style="font-size:0.85rem;color:var(--accent-yellow);">⚠ Uses your entire week — advances to next turn</div>
                </div>
                <div class="btn-group" style="justify-content:center;">
                    <button class="btn btn-primary btn-lg" onclick="GameUI.executeFundraisingBlitz()">MAKE THE CALLS</button>
                    <button class="btn btn-lg" onclick="GameUI.closeModal()">NEVERMIND</button>
                </div>
            </div>`);
    },

    executeFundraisingBlitz() {
        const result = window.GameEngine.applyActivityEffects('fundraisingBlitz');
        if (!result.ok) { this.showToast(result.reason, 'error'); return; }
        window.GameEngine.state.campaign.cash = window.GameEngine.state.finances.cashOnHand;

        this.closeModal();
        this.showToast(`Fundraising Blitz! Raised $${this.formatMoney(result.cashRaised)}! Now advancing the week...`, 'success');

        // Fundraising blitz uses the whole week — auto-advance
        setTimeout(() => this.handleEndWeek(), 800);
    },

    showPlatformModal() {
        const gs = window.GameEngine.state;
        if (!gs.platform) return;
        const shiftedThisWeek = gs.platformShiftedWeek === gs.week;
        const html = `
            <p class="text-muted mb-1" style="font-size:0.85rem;">
                States drift toward the candidate whose platform fits their priorities.
                You may shift <strong>one issue per week</strong>; every shift costs enthusiasm and credibility
                (flip-flops so far: <strong>${gs.flipFlops}</strong>).
                ${shiftedThisWeek ? '<br><span style="color:var(--accent-yellow);">You already repositioned this week.</span>' : ''}
            </p>
            <div class="platform-grid platform-modal-grid">
                ${window.GameConstants.ISSUES.map(issue => {
                    const stance = gs.platform[issue.key];
                    const oppStance = gs.opponentPlatform ? gs.opponentPlatform[issue.key] : null;
                    return `
                    <div class="platform-row">
                        <div class="platform-row-head">
                            <span class="platform-issue-label">${issue.label}</span>
                            <span class="platform-shift-btns">
                                <button class="btn btn-sm" onclick="GameUI.doShiftPlatform('${issue.key}', -1)" ${shiftedThisWeek || stance <= -2 ? 'disabled' : ''}>◀</button>
                                <button class="btn btn-sm" onclick="GameUI.doShiftPlatform('${issue.key}', 1)" ${shiftedThisWeek || stance >= 2 ? 'disabled' : ''}>▶</button>
                            </span>
                        </div>
                        <div class="platform-poles"><span>${issue.left}</span><span>${issue.right}</span></div>
                        <div class="platform-stops readonly">
                            ${[-2, -1, 0, 1, 2].map(v => `
                                <div class="platform-stop ${stance === v ? 'selected' : ''} ${oppStance === v ? 'opp-marker' : ''}">
                                    ${oppStance === v && stance !== v ? '·' : ''}
                                </div>`).join('')}
                        </div>
                    </div>`;
                }).join('')}
            </div>
            <p class="text-muted" style="font-size:0.7rem;margin-top:8px;">Your position ■ · Opponent's position ·</p>`;
        this.showModal('Policy Platform', html);
    },

    doShiftPlatform(issueKey, dir) {
        const result = window.GameEngine.shiftPlatform(issueKey, dir);
        this.showToast(result.message, result.ok ? 'warning' : 'error');
        if (result.ok) {
            if (result.headline) this.updateTicker([result.headline]);
            this.showPlatformModal(); // re-render with new state
            this.renderIntelPanel();
        }
    },

    buySecurityDetail() {
        const result = window.GameEngine.activateSecurityDetail();
        this.showToast(result.message, result.ok ? 'success' : 'warning');
        if (result.ok) {
            this.updateTopBar();
            this.renderActionPanel();
            this.renderIntelPanel();
        }
    },

    useCandidateMove() {
        const result=window.GameCommands.execute('candidateMove');
        this.showToast(result.ok?`${result.hook} launched.`:result.reason,result.ok?'success':'warning');
        this.renderGameScreen();
    },

    doActivity(activity) {
        const gs = window.GameEngine.state;
        const costMap = { rally: 60000, townhall: 30000, podcast: 5000, oppoResearch: 150000, fieldOffice: 200000, surrogateDeployment: 40000, gotv: window.GameConstants.EARLY_VOTE.GOTV_COST };
        const cost = costMap[activity] || 0;
        if (cost > 0 && gs.finances.cashOnHand < cost) {
            this.showToast(`Not enough cash! Need $${this.formatMoney(cost)}`, 'error');
            return;
        }
        const result = window.GameEngine.applyActivityEffects(activity);
        if (!result.ok) { this.showToast(result.reason, 'error'); return; }
        const labels = { rally: 'Rally', townhall: 'Town Hall', podcast: 'Podcast', interview: 'Interview', fundraisingBlitz: 'Fundraising Blitz', debatePrep: 'Debate Prep', surrogateDeployment: 'Surrogate Deployment', oppoResearch: 'Oppo Research', fieldOffice: 'Field Training', gotv: 'GOTV Push' };
        const msg = result.cashRaised ? `${labels[activity]}! Raised $${this.formatMoney(result.cashRaised)}` :
            result.gotvStates ? `GOTV Push! Banking early votes in ${result.gotvStates}` : `${labels[activity]} complete!`;
        this.showToast(msg, 'success');
        this.updateTopBar();
        this.renderCenterContent();
        this.renderIntelPanel();
    },

    // ═══════════════════════════════════════════════
    // MODALS
    // ═══════════════════════════════════════════════
    showModal(title, contentHtml, { required = false } = {}) {
        const overlay = document.getElementById('modal-overlay');
        if (overlay.classList.contains('hidden')) this._modalReturnFocus = document.activeElement;
        this._modalRequired = required;
        document.getElementById('modal-title').textContent = title;
        document.getElementById('modal-body').innerHTML = contentHtml;
        overlay.classList.remove('hidden');
        const modal=document.getElementById('modal-content');
        modal.querySelector('.modal-close').classList.toggle('hidden', required);
        const controls = () => [...modal.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], summary, [tabindex="0"]')]
            .filter(element => element.offsetParent !== null && !element.matches(':disabled'));
        modal.onkeydown=event=>{
            if (event.key==='Escape') { event.preventDefault(); this.closeModal(); }
            if (event.key==='Tab') {
                const nodes = controls();
                const first=nodes[0], last=nodes[nodes.length-1];
                if (event.shiftKey && document.activeElement===first) {event.preventDefault(); last?.focus();}
                else if (!event.shiftKey && document.activeElement===last) {event.preventDefault(); first?.focus();}
            }
        };
        (controls()[0] || modal).focus({ preventScroll: true });
        document.getElementById('app').inert = true;
        document.getElementById('mobile-nav').inert = true;
    },

    closeModal(event, resolved = false) {
        if (this._modalRequired && !resolved) return;
        if (event && event.target !== document.getElementById('modal-overlay')) return;
        document.getElementById('modal-overlay').classList.add('hidden');
        document.getElementById('app').inert = false;
        document.getElementById('mobile-nav').inert = false;
        this._modalRequired = false;
        this.stopBuilderPreview();
        if (this._modalReturnFocus?.isConnected) this._modalReturnFocus.focus({ preventScroll: true });
    },

    showVisitModal() {
        const contest = window.GameEngine.upcomingPrimaryContest();
        const due = new Set(contest?.states || []);
        const observed = window.GameEngine.getObservedPolling();
        const states = window.StateData.filter(s => s.isBattleground || due.has(s.id))
            .sort((a, b) => {
                return Number(due.has(b.id)) - Number(due.has(a.id))
                    || Math.abs(observed[a.id].player - observed[a.id].opponent) - Math.abs(observed[b.id].player - observed[b.id].opponent);
            });

        const html = `
            <p class="text-muted mb-1">Choose a state to visit. ${contest ? `Upcoming ${contest.name} states are listed first.` : 'Closest races are listed first.'} Cost: $80K and one action.</p>
            <div style="display:grid;gap:8px;max-height:400px;overflow-y:auto;">
                ${states.map(st => {
                    const poll = observed[st.id];
                    const margin = (poll.player - poll.opponent).toFixed(1);
                    const sign = margin > 0 ? '+' : '';
                    return `<button class="btn action-btn" onclick="GameUI.quickVisit('${st.id}');GameUI.closeModal();">
                        <span>${st.name}</span>
                        <span class="text-muted">${due.has(st.id) ? 'Primary contest' : st.electoralVotes + ' EV'}</span>
                        <span style="color:${margin > 0 ? 'var(--accent-green)' : 'var(--accent-red)'}">${due.has(st.id) ? `Outreach ${window.GameEngine.primaryStateContact(st.id).toFixed(1)}` : sign + margin}</span>
                    </button>`;
                }).join('')}
            </div>`;
        this.showModal('Visit State', html);
    },

    showAdBuyModal(preselectedState) {
        const gs = window.GameEngine.state;
        const ranked = window.GameEngine.getAdTargetRecommendations('digital').map(item => item.state);
        const rankedIds = new Set(ranked.map(state => state.id));
        const states = [...ranked, ...window.StateData.filter(state => !rankedIds.has(state.id))];
        const selectedState = preselectedState || states[0]?.id;
        this._adRequestId = window.SaveStore.careerId();
        this._adTone = 'positive';
        this._adType = 'digital';
        const html = `
            <form class="ad-planner" onsubmit="event.preventDefault();GameUI.executeAdBuy()">
                <div class="ad-inputs">
                    <label class="ad-field">Target state
                        <select id="ad-state" onchange="GameUI.updateAdEstimate()">
                            ${states.map((st,i) => `<option value="${st.id}" ${selectedState === st.id ? 'selected' : ''}>${i < 3 && i < ranked.length ? '★ ' : ''}${st.name} (${st.electoralVotes} EV)</option>`).join('')}
                        </select>
                    </label>
                    <fieldset class="ad-field">
                        <legend>Channel</legend>
                        <div class="ad-option-row">
                            <button type="button" class="btn btn-sm" id="ad-tv" aria-pressed="false" aria-label="📺 TV · broad persuasion" onclick="GameUI._selectAdType('tv')">📺 TV<span class="ad-channel-description"> · broad persuasion</span></button>
                            <button type="button" class="btn btn-sm selected" id="ad-digital" aria-pressed="true" aria-label="💻 Digital · targeted reach" onclick="GameUI._selectAdType('digital')">💻 Digital<span class="ad-channel-description"> · targeted reach</span></button>
                        </div>
                    </fieldset>
                    <fieldset class="ad-field">
                        <legend>Tone</legend>
                        <div class="ad-option-row">
                            <button type="button" class="btn btn-sm selected" id="tone-positive" aria-pressed="true" onclick="GameUI._selectToneBtn('positive')">☀️ Positive</button>
                            <button type="button" class="btn btn-sm" id="tone-contrast" aria-pressed="false" onclick="GameUI._selectToneBtn('contrast')">⚖️ Contrast</button>
                            <button type="button" class="btn btn-sm" id="tone-negative" aria-pressed="false" onclick="GameUI._selectToneBtn('negative')">🔥 Negative</button>
                        </div>
                    </fieldset>
                    <fieldset class="ad-field ad-budget-field">
                        <legend>Budget</legend>
                        <div class="ad-budget-control">
                            <input aria-label="Ad budget" type="range" class="spending-slider" id="ad-budget" min="50000" max="5000000" step="50000" value="250000" oninput="GameUI.syncAdBudget(this)">
                            <label><span aria-hidden="true">$</span><input aria-label="Exact ad budget in dollars" type="number" id="ad-budget-entry" min="50000" max="5000000" step="50000" inputmode="numeric" value="250000" required oninput="GameUI.syncAdBudget(this)"></label>
                        </div>
                        <div class="ad-buy-scale"><span>$50K minimum</span><span>$50K steps</span><span>$5M per order</span></div>
                    </fieldset>
                </div>
                <div class="ad-commit">
                    <div class="ad-impact-preview" id="ad-impact-preview" role="status"></div>
                    <div class="ad-purchase-row">
                        <div class="ad-cash"><span>Available</span> <strong>$${this.formatMoney(gs.finances.cashOnHand)}</strong></div>
                        <button class="btn btn-primary" id="ad-purchase" type="submit">LAUNCH AD CAMPAIGN</button>
                    </div>
                </div>
            </form>`;
        this.showModal('Run Ads', html);
        this.updateAdEstimate();
    },

    syncAdBudget(source) {
        const slider = document.getElementById('ad-budget');
        const exact = document.getElementById('ad-budget-entry');
        if (source === slider) exact.value = slider.value;
        else if (exact.checkValidity()) slider.value = exact.value;
        this.updateAdEstimate();
    },

    _selectAdType(type) {
        this._adType = type;
        this.updateAdOptionGroup('ad', ['tv','digital'], type);
    },

    _selectToneBtn(tone) {
        this._adTone = tone;
        this.updateAdOptionGroup('tone', ['positive','contrast','negative'], tone);
    },

    updateAdOptionGroup(prefix, options, selected) {
        for (const option of options) {
            const button = document.getElementById(`${prefix}-${option}`);
            if (!button) continue;
            button.classList.toggle('selected', option === selected);
            button.setAttribute('aria-pressed', String(option === selected));
        }
        this.updateAdEstimate();
    },

    updateAdEstimate() {
        const state = document.getElementById('ad-state');
        const budget = document.getElementById('ad-budget-entry');
        const out = document.getElementById('ad-impact-preview');
        const purchase = document.getElementById('ad-purchase');
        if (!state || !budget || !out || !purchase) return;
        const quote = budget.checkValidity() ? window.GameCommands.preview('ad', {
            stateId:state.value, channel:this._adType, tone:this._adTone, amount:budget.valueAsNumber,
        }) : { ok:false, reason:'Enter a budget between $50K and $5M in $50K steps.' };
        purchase.disabled = !quote.ok;
        out.classList.toggle('ad-quote-invalid', !quote.ok);
        if (!quote.ok) {
            out.textContent = quote.reason;
            return;
        }
        const effects = {
            positive: 'Builds your support.',
            contrast: 'Raises your support and weakens your opponent. Adds some public anger.',
            negative: 'Targets your opponent. Increases scandal exposure and public anger.',
        };
        const summary = document.createElement('strong');
        const impact = `Est. you +${quote.playerImpact.toFixed(1)} pts${quote.opponentImpact ? ` · opponent ${quote.opponentImpact.toFixed(1)} pts` : ''}`;
        summary.textContent = `$${this.formatMoney(quote.cost)} · ${impact}`;
        const detail = document.createElement('span');
        detail.textContent = effects[this._adTone];
        out.replaceChildren(summary,detail);
    },

    executeAdBuy() {
        const purchase = document.getElementById('ad-purchase');
        if (!purchase || purchase.disabled) return;
        const stateId = document.getElementById('ad-state').value;
        const budget = document.getElementById('ad-budget-entry').valueAsNumber;
        const type = this._adType;
        const tone = this._adTone;
        purchase.disabled = true;
        const result = window.GameEngine.applyAdBuy(stateId,type,budget,tone,this._adRequestId);
        if (!result.ok) {
            this.updateAdEstimate();
            this.showToast(result.reason,'error');
            return;
        }
        if (result.replayed) return;
        const st = window.StateData.find(state => state.id === stateId);
        this.showToast(`$${this.formatMoney(budget)} ${type.toUpperCase()} buy launched in ${st?.name || stateId}.`,'success');
        this.closeModal();
        this.updateTopBar();
        this.renderCenterContent();
        this.renderIntelPanel();
    },

    showCoalitionModal() {
        const coalitions = [
            { id: 'labor', icon: '⚒️', name: 'Labor & Unions', desc: 'Boost turnout and ground game in industrial states' },
            { id: 'youth', icon: '🎓', name: 'Young Voters', desc: 'Online influence and enthusiasm surge' },
            { id: 'suburban', icon: '🏡', name: 'Suburban Voters', desc: 'Win persuadable voters in swing counties' },
            { id: 'rural', icon: '🌾', name: 'Rural Outreach', desc: 'Compete in rural areas and small towns' },
            { id: 'minority', icon: '✊', name: 'Communities of Color', desc: 'Drive turnout in diverse urban centers' },
            { id: 'women', icon: '♀️', name: 'Women Voters', desc: 'Approval and persuadable voter boost' },
            { id: 'veterans', icon: '🎖️', name: 'Veterans & Military', desc: 'Credibility and surrogate strength' },
            { id: 'evangelical', icon: '⛪', name: 'Faith Communities', desc: 'Base turnout and enthusiasm' },
        ];

        const html = `
            <p class="text-muted mb-1">Choose a coalition to focus your outreach this week.</p>
            <div style="display:grid;gap:8px;">
                ${coalitions.map(c => `
                    <button class="btn action-btn" onclick="GameUI.doCoalition('${c.id}')">
                        <span class="action-icon">${c.icon}</span>
                        <div style="flex:1;text-align:left;">
                            <div style="font-weight:600;">${c.name}</div>
                            <div style="font-size:0.75rem;color:var(--text-secondary);">${c.desc}</div>
                        </div>
                    </button>
                `).join('')}
            </div>`;
        this.showModal('Build Coalition', html);
    },

    doCoalition(coalition) {
        const result = window.GameEngine.applyCoalitionBuilding(coalition);
        if (!result.ok) { this.showToast(result.reason, 'error'); return; }
        const names = { labor: 'Labor', youth: 'Youth', suburban: 'Suburban', rural: 'Rural', minority: 'Communities of Color', women: 'Women', veterans: 'Veterans', evangelical: 'Faith' };
        this.showToast(`${names[coalition]} coalition outreach complete!`, 'success');
        this.closeModal();
        this.updateTopBar();
        this.renderCenterContent();
    },

    // ═══════════════════════════════════════════════
    // VP PICK
    // ═══════════════════════════════════════════════
    showVPPickModal() {
        const gs = window.GameEngine.state;
        const nominee = gs.playerCandidate;
        const vpOptions = window.VPData.getOptionsForCandidate(nominee);
        const combined = [...vpOptions.curated, ...vpOptions.wildcard];

        const html = `
            <p class="text-muted mb-2">This is one of the most important decisions of your campaign. Your VP pick will affect your coalition, messaging, and electoral map for the rest of the race — and delivers a polling boost in their home state.</p>
            <div style="display:grid;gap:10px;">
                ${combined.map((vp, i) => `
                    <button class="btn action-btn" onclick="GameUI.pickVP(${i})" style="flex-direction:column;align-items:flex-start;padding:16px;">
                        <div style="font-weight:700;font-size:1rem;">${vp.name}</div>
                        <div style="font-size:0.8rem;color:var(--text-secondary);margin:4px 0;">${vp.description}</div>
                        <div style="font-size:0.75rem;color:var(--accent-green);">
                            ${this.formatVPEffects(vp.effects)}
                        </div>
                    </button>
                `).join('')}
            </div>`;

        this._vpOptions = combined;
        this.showModal('Choose Your Running Mate', html);
    },

    pickVP(index) {
        const vp = this._vpOptions[index];
        if (!vp) return;

        const result = window.GameEngine.processVPPick(vp);

        this.showToast(result.message || `VP Pick: ${vp.name}!`, 'success');
        this.closeModal();
        this.updateTopBar();
        this.renderCenterContent();

        // Now advance the week that was pending
        setTimeout(() => this.handleEndWeek(), 500);
    },

    // ═══════════════════════════════════════════════
    // MAP LIST VIEW (Mobile Alternative)
    // ═══════════════════════════════════════════════
    toggleMapView() {
        this.mapViewMode = this.mapViewMode === 'map' ? 'list' : 'map';
        this.renderTabContent();
        document.getElementById('state-view-toggle')?.focus({ preventScroll:true });
    },

    renderMapListView(container) {
        const polling = window.GameEngine.getObservedPolling();
        const states = window.StateData
            .filter(s => s.isBattleground && polling[s.id])
            .sort((a, b) => {
                const pa = polling[a.id], pb = polling[b.id];
                return Math.abs(pa.player - pa.opponent) - Math.abs(pb.player - pb.opponent);
            });

        container.innerHTML = `
            <h3 class="map-list-heading">Battleground states</h3>
            ${this.renderStateBrowseControls('Map view')}
            <div id="state-detail-area" class="state-detail-target" role="region" aria-label="State dossier" tabindex="-1"></div>
            ${states.map(st => {
                const poll = polling[st.id];
                if (!poll) return '';
                const margin = (poll.player - poll.opponent).toFixed(1);
                const pct = Math.round(poll.player);
                const opct = Math.round(poll.opponent);
                const trendIcon = poll.trend > 0.5 ? '▲' : poll.trend < -0.5 ? '▼' : '';
                const trendClass = poll.trend > 0.5 ? 'text-green' : poll.trend < -0.5 ? 'text-red' : '';
                return `
                    <button type="button" class="poll-card map-list-card" data-state="${st.id}" aria-label="${st.name}: ${pct}% to ${opct}%" aria-pressed="${this.selectedMapState === st.id}" aria-controls="state-detail-area" onclick="GameUI.handleStateClick('${st.id}')">
                        <span class="poll-card-header">
                            <span class="poll-card-state">${st.name} <span class="${trendClass}">${trendIcon}</span></span>
                            <span class="poll-card-ev">${st.electoralVotes} EV</span>
                        </span>
                        <span class="poll-mini-bar" aria-hidden="true">
                            <span class="poll-mini-${this.getPlayerColorClass()}" style="width:${pct / Math.max(1,pct + opct) * 100}%"></span>
                            <span class="poll-mini-${this.getOpponentColorClass()}" style="width:${opct / Math.max(1,pct + opct) * 100}%"></span>
                        </span>
                        <span class="poll-card-numbers">
                            <span class="text-${GameUI.getPlayerColorClass()}">${pct}%</span>
                            <span style="color:${margin > 0 ? 'var(--accent-green)' : 'var(--accent-red)'};font-weight:700;">${margin > 0 ? '+' : ''}${margin}</span>
                            <span class="text-${GameUI.getOpponentColorClass()}">${opct}%</span>
                        </span>
                    </button>`;
            }).join('')}`;
        if (this.selectedMapState) this.handleStateClick(this.selectedMapState,false,polling);
    },

    // ═══════════════════════════════════════════════
    // DEBATE SCREEN — news broadcast presentation
    // ═══════════════════════════════════════════════
    startDebate() {
        const gs = window.GameEngine.state;
        const DC = window.DebateContent;

        // Primary-phase debates are against your leading party rival
        const aliveRivals = gs.phase === 'primary' && gs.primary && !gs.primary.decided
            ? gs.primary.rivals.filter(r => !r.droppedOut) : [];
        const primaryMode = aliveRivals.length > 0;
        const oc = primaryMode
            ? aliveRivals.sort((a, b) => b.support - a.support)[0]
            : gs.opponentCandidate;

        // Opponent answer strategy: party + ideological lean (mirrors DebateSystem.generateResponses)
        const oppParty = oc.party === 'Democrat' ? 'democrat' : 'republican';
        const oppProgressive = (oc.ideologicalElasticity || 50) > 60;
        const opponentStrategy = oppParty === 'democrat'
            ? (oppProgressive ? 'democrat_progressive' : 'democrat_moderate')
            : (oppProgressive ? 'republican_conservative' : 'republican_moderate');

        const zeroScores = () => ({ viral: 0, donors: 0, press: 0, authenticity: 0, policy: 0, base: 0, suburban: 0 });
        this.debateCtx = {
            questions: window.EventSystem.DebateSystem.generateDebateQuestions(window.GameConstants.DEBATE_QUESTIONS_PER_ROUND),
            idx: 0,
            answered: false,
            playerScores: zeroScores(),
            opponentScores: zeroScores(),
            questionWins: { player: 0, opponent: 0, tie: 0 },
            moderator: DC.moderators[Math.floor(window.GameEngine.random('presentation') * DC.moderators.length)],
            introduction: DC.moderatorIntros[Math.floor(window.GameEngine.random('presentation') * DC.moderatorIntros.length)],
            opponentStrategy,
            debateNumber: gs.debatesCompleted + 1,
            advanceTimer: null,
            primaryMode,
            debateOpponent: oc,
        };
        // Keep legacy field in sync for anything reading it
        this.debateScores = this.debateCtx.playerScores;

        this.showScreen('debate');

        // Continuation shared by the optional 2D walkout and its immediate skip.
        this.autoSave();
        const beginDebate = () => {
            this.renderDebateStage();
            this.appendTranscript('moderator', this.debateCtx.introduction);
            setTimeout(() => this.renderDebateExchange(), 700);
        };

        // Offline 2D walkout; no WebGL dependency.
        const stage = document.getElementById('debate-stage');
        if (window.DebateWalkout && stage) {
            stage.innerHTML = '<div class="walkout-container" id="walkout-container"></div>';
            const container = document.getElementById('walkout-container');
            window.DebateWalkout.play(container, gs.playerCandidate, this.debateCtx.debateOpponent || gs.opponentCandidate, beginDebate);
        } else {
            beginDebate();
        }
    },

    renderDebateStage() {
        const stage = document.getElementById('debate-stage');
        const gs = window.GameEngine.state;
        const ctx = this.debateCtx;
        const pc = gs.playerCandidate;
        const oc = ctx.debateOpponent || gs.opponentCandidate;
        const pLast = pc.name.split(' ').pop();
        const oLast = oc.name.split(' ').pop();

        stage.innerHTML = `
            <div class="debate-broadcast">
                <div class="broadcast-header">
                    <div class="network-bug">${ctx.moderator.network} <span class="bug-divider">|</span> DECISION ${gs.isIncumbentRun?2032:2028}</div>
                    <div class="broadcast-title">${ctx.primaryMode?'PRIMARY DEBATE':`GENERAL-ELECTION DEBATE ${gs.isIncumbentRun?ctx.debateNumber:Math.max(1,ctx.debateNumber-1)} OF 3`}</div>
                    <div class="live-indicator"><span class="live-dot"></span>LIVE</div>
                </div>
                <div class="debate-stage-set">
                    <div class="stage-backdrop-stripes"></div>
                    <div class="debate-podium player" id="podium-player">
                        <div class="podium-avatar" style="border-color:${pc.color};box-shadow:0 0 18px ${pc.color}55;">${window.Portraits.html(pc)}</div>
                        <div class="podium-desk"></div>
                        <div class="podium-name-plate">${pLast.toUpperCase()} <span class="plate-you">(YOU)</span></div>
                    </div>
                    <div class="debate-moderator">
                        <div class="moderator-avatar">🎙️</div>
                        <div class="moderator-desk"></div>
                        <div class="moderator-name">${ctx.moderator.name}<br><span class="moderator-role">MODERATOR</span></div>
                    </div>
                    <div class="debate-podium opponent" id="podium-opponent">
                        <div class="podium-avatar" style="border-color:${oc.color};box-shadow:0 0 18px ${oc.color}55;">${window.Portraits.html(oc)}</div>
                        <div class="podium-desk"></div>
                        <div class="podium-name-plate">${oLast.toUpperCase()}</div>
                    </div>
                </div>
                <div class="debate-chyron" id="debate-chyron"></div>
                <div class="debate-choice-area" id="debate-choice-area"></div>
                <div class="debate-meter-row" id="debate-meter-row">
                    <span class="meter-tally" id="debate-tally">DEBATE SCORE — ${pLast.toUpperCase()} 0 · 0 ${oLast.toUpperCase()}</span>
                </div>
                <details class="broadcast-transcript" id="debate-transcript-panel">
                    <summary>Broadcast transcript</summary>
                    <div class="debate-transcript" id="debate-transcript" role="log" aria-label="Debate transcript" aria-live="off"></div>
                </details>
            </div>`;
    },

    appendTranscript(speaker, text, reaction) {
        const log = document.getElementById('debate-transcript');
        if (!log) return;
        const gs = window.GameEngine.state;
        const ctx = this.debateCtx;

        let chipHTML, lineClass;
        if (speaker === 'moderator') {
            lineClass = 'moderator';
            chipHTML = `<span class="speaker-chip moderator-chip">🎙️ ${ctx.moderator.name.toUpperCase()}</span>`;
        } else if (speaker === 'player') {
            const c = gs.playerCandidate;
            lineClass = 'player';
            chipHTML = `<span class="speaker-chip" style="color:${c.color};">${window.Portraits.html(c, 'portrait-chip')} ${c.name.split(' ').pop().toUpperCase()} (YOU)</span>`;
        } else {
            const c = ctx.debateOpponent || gs.opponentCandidate;
            lineClass = 'opponent';
            chipHTML = `<span class="speaker-chip" style="color:${c.color};">${window.Portraits.html(c, 'portrait-chip')} ${c.name.split(' ').pop().toUpperCase()}</span>`;
        }

        const line = document.createElement('div');
        line.className = `transcript-line ${lineClass}`;
        line.innerHTML = `${chipHTML}<div class="transcript-text">${text}</div>` +
            (reaction ? `<div class="transcript-reaction">${reaction}</div>` : '');
        log.appendChild(line);
        log.scrollTop = log.scrollHeight;

        // Speaking pulse on the active podium
        document.querySelectorAll('.podium-avatar.speaking').forEach(el => el.classList.remove('speaking'));
        const podium = speaker === 'player' ? 'podium-player' : speaker === 'opponent' ? 'podium-opponent' : null;
        if (podium) {
            const avatar = document.querySelector(`#${podium} .podium-avatar`);
            if (avatar) avatar.classList.add('speaking');
        }
    },

    renderDebateExchange() {
        const ctx = this.debateCtx;
        const q = ctx.questions[ctx.idx];
        ctx.answered = false;

        // Chyron lower-third slides in with the topic
        const chyron = document.getElementById('debate-chyron');
        chyron.innerHTML = `
            <div class="chyron-inner">
                <span class="chyron-tab">QUESTION ${ctx.idx + 1} OF ${ctx.questions.length}</span>
                <span class="chyron-topic">${q.topic.toUpperCase()}</span>
            </div>`;

        this.appendTranscript('moderator', `"${q.question}"`);

        const choiceArea = document.getElementById('debate-choice-area');
        document.getElementById('debate-transcript-panel').open = false;
        choiceArea.innerHTML = `
            <h2 class="debate-question-prompt" id="debate-question-prompt" tabindex="-1">${this.escapeHtml(q.question)}</h2>
            ${this.renderDebateEvidence(q)}
            <div class="debate-responses" role="group" aria-labelledby="debate-question-prompt">
                ${q.responses.map((r, i) => `
                    <button type="button" class="debate-response debate-response-card" onclick="GameUI.handleDebateResponse(${i})">
                        <span class="debate-response-copy">${this.escapeHtml(r.text)}</span>
                        <span class="choice-risk risk-${r.riskLevel}">${r.riskLevel}</span>
                        ${r.pledge ? `<small class="text-muted">Recorded pledge · Month ${r.pledge.dueMonth} deadline</small>` : ''}
                    </button>
                `).join('')}
            </div>`;
        const prompt = document.getElementById('debate-question-prompt');
        prompt.focus({ preventScroll:true });
        prompt.scrollIntoView({ block:'nearest', behavior:'instant' });
    },

    renderDebateEvidence(question) {
        const evidence = question.evidence;
        if (!evidence?.rows?.length) return '';
        const date = evidence.term && evidence.month ? ` · Term ${evidence.term}, month ${evidence.month}` : '';
        return `<details class="campaign-summary debate-evidence">
            <summary>Evidence for this question${date}</summary>
            <dl class="debate-evidence-rows">${evidence.rows.map(row =>
                `<div><dt>${this.escapeHtml(row.label)}</dt><dd>${this.escapeHtml(row.value)}</dd></div>`).join('')}</dl>
        </details>`;
    },

    handleDebateResponse(responseIdx) {
        const answer=window.DebateRound.answer(this.debateCtx,responseIdx);
        if (!answer) return;
        this.renderAnsweredDebateQuestion();
        this.autoSave();
    },

    renderAnsweredDebateQuestion() {
        const ctx=this.debateCtx, answer=ctx.lastAnswer, q=ctx.questions[ctx.idx];
        if (!answer) { this.nextDebateQuestion(); return; } // one-time legacy checkpoint
        const transcript = document.getElementById('debate-transcript-panel');
        transcript.open = true;
        const transcriptLog = document.getElementById('debate-transcript');
        if (!transcriptLog.lastElementChild?.classList.contains('moderator')) this.appendTranscript('moderator', q.question);
        const response=q.responses[answer.index];
        this.appendTranscript('player',response.text,[answer.consistency,answer.preparation,
            answer.verdict ? `LIVE FACT CHECK — ${answer.verdict}: ${q.factCheck}` : '',
            answer.pledge ? `Pledge recorded. Deadline: term ${answer.pledge.term}, month ${answer.pledge.dueMonth}.` : ''
        ].filter(Boolean).join(' '));
        this.appendTranscript('opponent',answer.opponentText);
        this.showQuestionVerdict(answer.playerScore,answer.opponentScore);
    },

    showQuestionVerdict(playerQScore, oppQScore) {
        const ctx = this.debateCtx;
        const gs = window.GameEngine.state;
        const DC = window.DebateContent;
        const pc = gs.playerCandidate;
        const oc = ctx.debateOpponent || gs.opponentCandidate;
        const pLast = pc.name.split(' ').pop();
        const oLast = oc.name.split(' ').pop();

        let verdict, reactionPool;
        if (playerQScore > oppQScore + 3) { verdict = 'player'; reactionPool = DC.audienceReactions.strong; }
        else if (oppQScore > playerQScore + 3) { verdict = 'opponent'; reactionPool = DC.audienceReactions.weak; }
        else { verdict = 'tie'; reactionPool = DC.audienceReactions.neutral; }
        const reaction = ctx.lastAnswer?.reaction || 'The audience weighs both answers.';
        const total = Math.max(1, Math.max(0, playerQScore) + Math.max(0, oppQScore));
        const pPct = Math.round((Math.max(0, playerQScore) / total) * 100);

        const meterRow = document.getElementById('debate-meter-row');
        meterRow.innerHTML = `
            <div class="audience-meter">
                <span class="meter-name" style="color:${pc.color};">${pLast.toUpperCase()}</span>
                <div class="meter-track">
                    <div class="meter-fill player" style="width:${pPct}%;background:${pc.color};"></div>
                    <div class="meter-fill opponent" style="width:${100 - pPct}%;background:${oc.color};"></div>
                </div>
                <span class="meter-name" style="color:${oc.color};">${oLast.toUpperCase()}</span>
            </div>
            <div class="meter-reaction">${reaction}</div>
            <span class="meter-tally" id="debate-tally">DEBATE SCORE — ${pLast.toUpperCase()} ${ctx.questionWins.player} · ${ctx.questionWins.opponent} ${oLast.toUpperCase()}${ctx.questionWins.tie ? ` (${ctx.questionWins.tie} EVEN)` : ''}</span>`;

        // Continue button + auto-advance
        const choiceArea = document.getElementById('debate-choice-area');
        choiceArea.innerHTML = `<div class="debate-answer-result"><h2 class="debate-question-prompt">${this.escapeHtml(ctx.questions[ctx.idx].question)}</h2><p>${this.escapeHtml(reaction)}</p><button class="btn btn-primary" id="debate-continue-btn" onclick="GameUI.nextDebateQuestion()">${ctx.idx + 1 >= ctx.questions.length ? 'CLOSING — GO TO COVERAGE' : 'NEXT QUESTION'} →</button></div>`;
        document.getElementById('debate-continue-btn').focus({ preventScroll:true });
        // The player controls reading pace; focus and checkpoints stay stable.
        this.autoSave();
    },

    nextDebateQuestion() {
        const ctx = this.debateCtx;
        if (!ctx) return;
        if (ctx.advanceTimer) { clearTimeout(ctx.advanceTimer); ctx.advanceTimer = null; }

        ctx.idx++;
        ctx.lastAnswer=null;
        if (ctx.idx >= ctx.questions.length) {
            this.showDebateResults();
        } else {
            this.renderDebateExchange();
        }
        this.autoSave();
    },

    showDebateResults() {
        const ctx = this.debateCtx;
        const gs = window.GameEngine.state;
        const DC = window.DebateContent;
        const pc = gs.playerCandidate;
        const oc = ctx.debateOpponent || gs.opponentCandidate;
        const pLast = pc.name.split(' ').pop();
        const oLast = oc.name.split(' ').pop();

        // Head-to-head verdict from the (frozen) DebateSystem
        const {winner,result}=window.DebateRound.complete(ctx);

        const winnerName = winner === 'player' ? pLast : winner === 'opponent' ? oLast : null;
        const loserName = winner === 'player' ? oLast : winner === 'opponent' ? pLast : null;

        // Snap poll: score gap plus polling noise
        const pTotal = Object.values(ctx.playerScores).reduce((a, b) => a + b, 0);
        const oTotal = Object.values(ctx.opponentScores).reduce((a, b) => a + b, 0);
        const gap = pTotal - oTotal;
        const presentation = () => window.GameEngine.random('presentation');
        const snapPlayer = ctx.coverage?.snapPlayer ?? Math.max(32, Math.min(68, Math.round(50 + gap * 0.35 + (presentation() - 0.5) * 4)));
        const snapOutlet = ctx.coverage?.snapOutlet || DC.snapPollOutlets[Math.floor(presentation() * DC.snapPollOutlets.length)];

        const quotePool = winner === 'player' ? DC.punditQuotes.playerWin :
                          winner === 'opponent' ? DC.punditQuotes.opponentWin : DC.punditQuotes.tie;
        const unusedQuotes = [...quotePool];
        const quotes = ctx.coverage?.quotes || Array.from({ length: Math.min(2, unusedQuotes.length) }, () => {
            const [quote] = unusedQuotes.splice(Math.floor(presentation() * unusedQuotes.length), 1);
            return quote.replace(/{WINNER}/g, winnerName || pLast).replace(/{LOSER}/g, loserName || oLast);
        });
        ctx.coverage={snapPlayer,snapOutlet,quotes};this.autoSave();

        const dims = ['policy', 'authenticity', 'viral', 'press', 'base', 'suburban', 'donors'];
        const dimLabels = { policy: 'Policy', authenticity: 'Authenticity', viral: 'Viral', press: 'Press', base: 'Base', suburban: 'Suburban', donors: 'Donors' };
        const scoreboardHTML = dims.map(d => {
            const p = Math.round(ctx.playerScores[d]);
            const o = Math.round(ctx.opponentScores[d]);
            const leader = p > o ? 'player' : o > p ? 'opponent' : 'tie';
            return `<div class="debate-score-item">
                <div class="score-val"><span style="color:${leader === 'player' ? pc.color : 'var(--text-secondary)'}">${p}</span> <span class="score-vs">/</span> <span style="color:${leader === 'opponent' ? oc.color : 'var(--text-secondary)'}">${o}</span></div>
                <div class="score-label">${dimLabels[d]}</div>
            </div>`;
        }).join('');

        const bannerClass = winner === 'player' ? this.getPlayerColorClass() : winner === 'opponent' ? this.getOpponentColorClass() : 'tie';
        const bannerText = winner === 'tie' ? 'NO CLEAR WINNER — PUNDITS SPLIT' :
            `${(winnerName || '').toUpperCase()} WINS THE DEBATE`;

        const stage = document.getElementById('debate-stage');
        stage.innerHTML = `
            <div class="debate-broadcast debate-coverage">
                <div class="broadcast-header">
                    <div class="network-bug">${ctx.moderator.network} <span class="bug-divider">|</span> POST-DEBATE COVERAGE</div>
                    <div class="broadcast-title">DEBATE ${ctx.debateNumber} ANALYSIS</div>
                    <div class="live-indicator"><span class="live-dot"></span>LIVE</div>
                </div>
                <div class="coverage-verdict-banner ${bannerClass}-call">${bannerText}</div>
                <div class="snap-poll">
                    <div class="snap-poll-title">${snapOutlet.toUpperCase()} — "WHO WON TONIGHT'S DEBATE?"</div>
                    <div class="snap-poll-bar">
                        <div class="snap-poll-side" style="width:${snapPlayer}%;background:${pc.color};">${pLast} ${snapPlayer}%</div>
                        <div class="snap-poll-side" style="width:${100 - snapPlayer}%;background:${oc.color};">${oLast} ${100 - snapPlayer}%</div>
                    </div>
                </div>
                <div class="pundit-quotes">
                    ${quotes.map(qt => `<div class="pundit-quote">${qt}</div>`).join('')}
                </div>
                <div class="debate-scoreboard coverage-scoreboard">${scoreboardHTML}</div>
                <div class="coverage-tally">
                    QUESTIONS — ${pLast.toUpperCase()}: ${ctx.questionWins.player} &nbsp;·&nbsp; ${oLast.toUpperCase()}: ${ctx.questionWins.opponent} &nbsp;·&nbsp; EVEN: ${ctx.questionWins.tie}
                    <div class="coverage-assessment">Campaign verdict: <strong>${result.assessment}</strong></div>
                </div>
                <button class="btn btn-primary btn-lg mt-2" onclick="GameUI.returnFromDebate()">RETURN TO CAMPAIGN</button>
            </div>`;

        this.updateTicker([
            winner === 'tie' ? `DEBATE ${ctx.debateNumber}: PUNDITS SPLIT ON WINNER` :
                `DEBATE ${ctx.debateNumber}: ${(winnerName || '').toUpperCase()} DECLARED WINNER IN SNAP POLLS`,
        ]);
    },

    returnFromDebate() {
        this.showScreen('game');
        this.renderGameScreen();
        this.debateCtx=null;this.autoSave();
    },

    // ═══════════════════════════════════════════════
    // ELECTION NIGHT
    // ═══════════════════════════════════════════════
    startElectionNight() {
        this.showScreen('election-night');
        const nightData = window.GameEngine.generateElectionNight();
        this.autoSave();

        // Election night is a portrait-and-map 2D broadcast. No WebGL gate,
        // GPU scene, or separate recap handoff is required.
        this.animateElectionNight(nightData);
    },

    animateElectionNight(nightData) {
        const container = document.getElementById('election-night-content');
        const gs = window.GameEngine.state;
        const results = nightData.results;
        const calls = nightData.calls;
        const pLast = results.playerName.split(' ').pop();
        const oLast = results.opponentName.split(' ').pop();

        // Build the night's feed schedule: poll-close waves, too-close notices, projections
        const schedule = [];
        const waveMinutes = { '7:00 PM': 0, '7:30 PM': 30, '8:00 PM': 60, '9:00 PM': 120, '10:00 PM': 180, '11:00 PM': 240, '1:00 AM': 360 };
        for (const [label, ids] of Object.entries(window.GameConstants.POLL_CLOSE_TIMES)) {
            schedule.push({ t: waveMinutes[label], type: 'wave', label, count: ids.length });
        }
        for (const call of calls) {
            if (call.tooCloseToCall) schedule.push({ t: call.closeMinutes + 5, type: 'tooclose', call });
            schedule.push({ t: call.callMinutes, type: 'call', call });
        }
        schedule.sort((a, b) => a.t - b.t);

        this.enCtx = {
            schedule, idx: 0, sim: 0,
            playerEV: 0, oppEV: 0,
            results, projected: false, timer: null,
            totalVotes: results.voteTotals.total,
            reportedStates: [],
        };

        const uncalledFill = () => '#3a4560';
        container.innerHTML = `
            <div class="en-broadcast">
                <div class="broadcast-header en-broadcast-header">
                    <div class="network-bug">GNN <span class="bug-divider">|</span> ELECTION NIGHT IN AMERICA</div>
                    <div class="en-clock" id="en-clock">7:00 PM ET</div>
                    <div class="live-indicator"><span class="live-dot"></span>LIVE</div>
                </div>
                <div class="en-ev-bar-wrap">
                    <div class="en-ev-names">
                        <span class="en-ticket-name text-${this.getPlayerColorClass()}"><span class="en-ticket-portrait">${window.Portraits.html(gs.playerCandidate)}</span><strong id="en-player-ev">0</strong> ${pLast.toUpperCase()}</span>
                        <span class="en-ev-needed">270 TO WIN</span>
                        <span class="en-ticket-name text-${this.getOpponentColorClass()}">${oLast.toUpperCase()} <strong id="en-opp-ev">0</strong><span class="en-ticket-portrait">${window.Portraits.html(gs.opponentCandidate)}</span></span>
                    </div>
                    <div class="en-ev-bar">
                        <div class="en-ev-fill player" id="en-ev-fill-player" style="background:${this.getPlayerColorVar()};"></div>
                        <div class="en-ev-fill opponent" id="en-ev-fill-opponent" style="background:${this.getOpponentColorVar()};"></div>
                        <div class="en-ev-marker"></div>
                    </div>
                </div>
                <div class="key-race-alert" id="key-race-alert"></div>
                <div class="en-main">
                    <div class="en-map-wrap">${this.buildSVGMap(gs, { fillOverride: uncalledFill })}</div>
                    <div class="en-feed-col">
                        <div class="en-feed-title">RACE CALLS</div>
                        <div class="en-feed" id="en-feed"></div>
                    </div>
                </div>
                <div class="en-popvote" id="en-popvote">POPULAR VOTE — COUNTING FIRST RESULTS…</div>
                <div style="text-align:center;margin-top:10px;">
                    <button class="btn btn-sm" id="en-skip-btn" onclick="GameUI.skipElectionNight()">SKIP AHEAD ⏩</button>
                </div>
                <div id="en-winner-banner"></div>
            </div>`;

        // 1 sim-hour ≈ 6 seconds
        this.enCtx.timer = setInterval(() => this.tickElectionNight(2), 200);
    },

    tickElectionNight(minutes) {
        const ctx = this.enCtx;
        if (!ctx) return;
        const lastT = ctx.schedule.length ? ctx.schedule[ctx.schedule.length - 1].t : 0;
        ctx.sim = Math.min(ctx.sim + minutes, lastT + 5);

        // Clock
        const clockEl = document.getElementById('en-clock');
        if (clockEl) {
            const total = 19 * 60 + ctx.sim; // 7:00 PM start
            const h24 = Math.floor(total / 60) % 24;
            const m = total % 60;
            const h12 = ((h24 + 11) % 12) + 1;
            clockEl.textContent = `${h12}:${String(m).padStart(2, '0')} ${h24 >= 12 ? 'PM' : 'AM'} ET`;
        }

        // Process due feed items
        while (ctx.idx < ctx.schedule.length && ctx.schedule[ctx.idx].t <= ctx.sim) {
            this.processElectionNightItem(ctx.schedule[ctx.idx]);
            ctx.idx++;
        }

        // Every reported count comes from the finalized state ballot ledger.
        const votes = window.ElectionSystem.reportedVotes(ctx.results, ctx.reportedStates);
        const counted = ctx.totalVotes ? votes.total / ctx.totalVotes : 0;
        const popEl = document.getElementById('en-popvote');
        if (popEl) {
            popEl.textContent = `POPULAR VOTE (${Math.round(counted * 100)}% REPORTING) — ` +
                `${ctx.results.playerName.split(' ').pop().toUpperCase()}: ${votes.player.toLocaleString()} · ` +
                `${ctx.results.opponentName.split(' ').pop().toUpperCase()}: ${votes.opponent.toLocaleString()}`;
        }

        if (ctx.idx >= ctx.schedule.length) {
            clearInterval(ctx.timer);
            ctx.timer = null;
            const skipBtn = document.getElementById('en-skip-btn');
            if (skipBtn) skipBtn.style.display = 'none';
            setTimeout(() => this.showWinner(ctx.results), 800);
        }
    },

    processElectionNightItem(item) {
        const ctx = this.enCtx;
        const feed = document.getElementById('en-feed');
        if (!feed) return;
        const pLast = ctx.results.playerName.split(' ').pop();
        const oLast = ctx.results.opponentName.split(' ').pop();

        if (item.type === 'wave') {
            const el = document.createElement('div');
            el.className = 'en-feed-wave';
            el.textContent = `${item.label} — POLLS CLOSE IN ${item.count} ${item.count === 1 ? 'STATE' : 'STATES'}`;
            feed.prepend(el);
            return;
        }

        if (item.type === 'tooclose') {
            const el = document.createElement('div');
            el.className = 'state-call tooclose-call';
            el.innerHTML = `⚖️ ${item.call.stateName.toUpperCase()} — TOO CLOSE TO CALL`;
            feed.prepend(el);
            return;
        }

        // Projection
        const call = item.call;
        const isPlayer = call.winner === 'player';
        if (isPlayer) ctx.playerEV += call.ev; else ctx.oppEV += call.ev;
        ctx.reportedStates.push(call.stateId);

        const winnerLast = isPlayer ? pLast : oLast;
        const callClass = isPlayer ? this.getPlayerColorClass() : this.getOpponentColorClass();
        const el = document.createElement('div');
        el.className = `state-call ${callClass}-call`;
        el.innerHTML = `GNN PROJECTS: <strong>${call.stateName.toUpperCase()}</strong> — ${winnerLast.toUpperCase()} <span class="call-ev">${call.ev} EV</span>`;
        feed.prepend(el);

        // Color the state on the map (path + side chip)
        const fill = isPlayer ? this.getPartyMapColor(this.getPlayerColorClass()) : this.getPartyMapColor(this.getOpponentColorClass());
        const path = document.querySelector(`.en-map-wrap .state-path[data-state="${call.stateId}"]`);
        if (path) path.setAttribute('fill', fill);
        const chip = document.querySelector(`.en-map-wrap .map-side-chip[data-state="${call.stateId}"] rect`);
        if (chip) chip.setAttribute('fill', fill);

        // EV counters + race bar
        const pEl = document.getElementById('en-player-ev');
        const oEl = document.getElementById('en-opp-ev');
        if (pEl) pEl.textContent = ctx.playerEV;
        if (oEl) oEl.textContent = ctx.oppEV;
        const pFill = document.getElementById('en-ev-fill-player');
        const oFill = document.getElementById('en-ev-fill-opponent');
        if (pFill) pFill.style.width = `${(ctx.playerEV / 538) * 100}%`;
        if (oFill) oFill.style.width = `${(ctx.oppEV / 538) * 100}%`;

        // Key race alert for battlegrounds
        const st = window.StateData.find(s => s.id === call.stateId);
        if (st && st.isBattleground) {
            const alertEl = document.getElementById('key-race-alert');
            if (alertEl) {
                alertEl.innerHTML = `
                    <div class="chyron-inner">
                        <span class="chyron-tab">KEY RACE ALERT</span>
                        <span class="chyron-topic">GNN PROJECTS ${call.stateName.toUpperCase()}: ${winnerLast.toUpperCase()} +${call.margin}</span>
                    </div>`;
                clearTimeout(this._keyRaceTimer);
                this._keyRaceTimer = setTimeout(() => { if (alertEl) alertEl.innerHTML = ''; }, 3500);
            }
        }

        // Winner projection the moment someone crosses 270
        if (!ctx.projected && (ctx.playerEV >= 270 || ctx.oppEV >= 270)) {
            ctx.projected = true;
            const banner = document.getElementById('en-winner-banner');
            if (banner) {
                const winName = ctx.playerEV >= 270 ? pLast : oLast;
                const total = 19 * 60 + ctx.sim;
                const h24 = Math.floor(total / 60) % 24;
                const h12 = ((h24 + 11) % 12) + 1;
                const callTime = `${h12}:${String(total % 60).padStart(2, '0')} ${h24 >= 12 ? 'PM' : 'AM'} ET`;
                banner.innerHTML = `<div class="en-projection-flash">🚨 GNN PROJECTION (${callTime}): <strong>${winName.toUpperCase()} ELECTED PRESIDENT</strong> — COUNTING CONTINUES…</div>`;
            }
        }
    },

    skipElectionNight() {
        const ctx = this.enCtx;
        if (!ctx) return;
        // Fast-forward the whole night
        this.tickElectionNight(24 * 60);
    },

    getPartyMapColor(partyClass) {
        return partyClass === 'dem' ? '#2166d4' : '#d42121';
    },

    showWinner(results) {
        const banner = document.getElementById('en-winner-banner');
        const gs = window.GameEngine.state;
        if (results.winner==='pending') {
            banner.innerHTML='<div class="winner-banner"><h2>CONTINGENT ELECTION — HOUSE DEADLOCK</h2><p>Neither candidate has 270 electoral votes or 26 state delegations. The Senate selects the vice president separately; the presidency has not been awarded.</p><button class="btn" onclick="GameUI.resolveContingentElection(true)">NEGOTIATE A CROSS-PARTY GOVERNING AGREEMENT</button><button class="btn" onclick="GameUI.resolveContingentElection(false)">CONCEDE THE HOUSE BALLOT</button></div>';
            this._lastResults=results;this.autoSave();return;
        }
        const isPlayerWin = results.winner === 'player';
        const winnerName = isPlayerWin ? results.playerName : results.opponentName;
        const winnerEV = isPlayerWin ? results.playerEV : results.opponentEV;
        const winnerParty = isPlayerWin ? this.getPlayerColorClass() : this.getOpponentColorClass();
        const winClass = winnerParty + '-winner';

        // Campaign retrospective
        const debatesWon = (gs.debateHistory || []).filter(d => d.winner === 'player').length;
        const debatesTotal = (gs.debateHistory || []).length;
        const endorsementCount = (gs.endorsements || []).length;
        const oppEndorsementCount = (gs.opponentEndorsements || []).length;
        const vpName = gs.vpChoice ? (gs.vpChoice.name || gs.vpChoice) : '—';
        const autopsy = window.GameEngine.buildCampaignAutopsy(results);
        const tipping = autopsy.tippingPoint ? `${autopsy.tippingPoint.name} · ${autopsy.tippingPoint.margin.toFixed(1)} pts · ${autopsy.tippingPoint.ev} EV` : 'No single tipping state';
        const route = autopsy.missedPath;
        const paths = route.length ? route.slice(0, 5).map(s => `${s.name} (${s.margin.toFixed(1)} pts, ${s.ev} EV)`).join(' · ')
            + (route.length > 5 ? ` · and ${route.length - 5} more` : '') : '—';

        banner.innerHTML = `
            <div class="winner-banner ${winClass}">
                <h2>${isPlayerWin ? '🎉 VICTORY!' : '😞 DEFEAT'}</h2>
                <p style="font-size:1.3rem;margin-bottom:0.5rem;">${results.contingent?`${winnerName} is selected by the House after an Electoral College deadlock.`:`${winnerName} wins the presidency with ${winnerEV} electoral votes!`}</p>
                ${results.contingent?`<p>State delegations: you ${results.contingent.player}, opponent ${results.contingent.opponent}; 26 needed. Senate VP decision: ${results.contingent.vicePresident}.</p>`:''}
                <p class="text-muted">Popular vote: ${results.playerName} ${Math.round(results.nationalPopularVote.player)}% — ${results.opponentName} ${Math.round(results.nationalPopularVote.opponent)}%</p>
                <div class="en-retro">
                    <div class="en-retro-title">CAMPAIGN RETROSPECTIVE</div>
                    <div class="en-retro-grid">
                        <div class="en-retro-item"><div class="retro-val">${results.playerEV}</div><div class="retro-label">Electoral Votes</div></div>
                        <div class="en-retro-item"><div class="retro-val">${debatesWon}/${debatesTotal}</div><div class="retro-label">Debates Won</div></div>
                        <div class="en-retro-item"><div class="retro-val">${endorsementCount} vs ${oppEndorsementCount}</div><div class="retro-label">Endorsements</div></div>
                        <div class="en-retro-item"><div class="retro-val">$${this.formatMoney(gs.finances.totalRaised)}</div><div class="retro-label">Total Raised</div></div>
                        <div class="en-retro-item"><div class="retro-val">${vpName}</div><div class="retro-label">Running Mate</div></div>
                    </div>
                    <div class="campaign-autopsy">
                        <div class="en-retro-title">CAMPAIGN AUTOPSY</div>
                        <p>${autopsy.verdict}</p>
                        <div class="autopsy-grid">
                            <div><span>Tipping point</span><strong>${tipping}</strong></div>
                            ${route.length ? `<div><span>Closest missed path to 270</span><strong>${paths}</strong></div>` : ''}
                            <div><span>Strongest indicators</span><strong>${autopsy.strengths.join(' · ')}</strong></div>
                            <div><span>Weakest indicators</span><strong>${autopsy.weaknesses.join(' · ')}</strong></div>
                            <div><span>Budget efficiency</span><strong>$${this.formatMoney(autopsy.costPerEV)} per EV · $${this.formatMoney(autopsy.cashLeft)} unspent</strong></div>
                        </div>
                    </div>
                </div>
                <div class="mt-2 btn-group" style="justify-content:center;">
                    ${isPlayerWin ? `<button class="btn btn-primary btn-lg" onclick="GameUI.startTransition()">🏛️ FORM YOUR GOVERNMENT →</button>` : ''}
                    ${gs.concurrentCampaign?'<button class="btn btn-primary" onclick="GameUI.openGoverning()">FINISH THE TERM →</button>':''}
                    <button class="btn ${isPlayerWin ? '' : 'btn-primary'} btn-lg" onclick="GameUI.startNewGame()">PLAY AGAIN</button>
                    <button class="btn btn-lg" onclick="GameUI.showScreen('title')">MAIN MENU</button>
                </div>
            </div>`;
        this._lastResults = results;
        banner.scrollIntoView({ behavior: 'smooth', block: 'center' });

        // Update ticker
        this.updateTicker([
            `BREAKING: ${winnerName.toUpperCase()} ELECTED PRESIDENT OF THE UNITED STATES`,
            `${winnerEV} ELECTORAL VOTES — ${winnerName.toUpperCase()} CLAIMS VICTORY`,
            `THE ${gs.isIncumbentRun?2032:2028} PRESIDENTIAL RACE IS OVER — ${winnerName.toUpperCase()} WINS`
        ]);
    },

    // ═══════════════════════════════════════════════
    // THE FIRST TERM (presidency mode)
    // ═══════════════════════════════════════════════
    startPresidency() {
        const p = window.PresidencySystem.begin();
        this.showScreen('presidency');
        this.renderPresidency();
        this.autoSave();
        if (!p.over && !p.signature) this.showSignaturePicker();
    },

    resolveContingentElection(negotiate) {
        const gs=window.GameEngine.state, result=gs.electionResult;
        if (result?.winner!=='pending') return;
        const winner=negotiate?'player':'opponent';
        gs.contingentDecision={winner,agreement:negotiate?'Cross-party cabinet and budget agreement':'Concession',year:gs.isIncumbentRun?2032:2028};
        if(negotiate) {gs.campaign.enthusiasm-=8;gs.campaign.momentum-=5;}
        result.winner=winner; result.contingent[winner]=26; result.contingent[winner==='player'?'opponent':'player']=24;
        result.contingent.tied=0; result.contingent.winner=winner;
        gs.career.elections[gs.career.elections.length-1].winner=winner;
        window.CareerSystem.record('contingent_election',gs.contingentDecision);
        this.showWinner(result);this.autoSave();
    },

    showSignaturePicker() {
        const career = window.CareerSystem && window.CareerSystem.ensure(window.GameEngine.state);
        const used = new Set(career ? [...career.completedSignatures, ...career.failedSignatures] : []);
        const cards = window.PresidencySystem.SIGNATURES.filter(s => !used.has(s.id)).map(s => `
            <div class="signature-option" role="button" tabindex="0" aria-label="Choose ${s.name}" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" onclick="GameUI.chooseSignature('${s.id}')">
                <div class="sig-icon">${s.icon}</div>
                <div class="sig-main">
                    <div class="sig-name">${s.name}</div>
                    <div class="sig-blurb">${s.blurb}</div>
                </div>
            </div>`).join('');
        this.showModal('🏛️ YOUR SIGNATURE INITIATIVE', `
            <p class="text-muted" style="margin-bottom:12px;">Every presidency is remembered for one thing. Choose the goal you'll chase for four years — matched bills and a dedicated national push move it forward, and finishing it defines your legacy.</p>
            <div class="signature-list">${cards}</div>`, { required: true });
    },

    chooseSignature(id) {
        window.PresidencySystem.chooseSignature(id);
        if (!window.GameEngine.state.presidency.signature) return;
        this.closeModal(null, true);
        this.renderPresidency();
        this.autoSave();
    },

    renderPresidency() {
        const gs = window.GameEngine.state;
        const p = gs.presidency;
        const host = document.getElementById('presidency-content');
        if (!p || !host) return;
        if (p.over) { host.innerHTML = this.renderLegacyReport(); document.getElementById('toast-container').replaceChildren(); return; }

        const PS = window.PresidencySystem;
        PS._ensureLivingState(p);
        window.Simulation.ensure(p);
        const partyClass = gs.playerCandidate.party === 'Democrat' ? 'dem' : 'rep';
        const e = p.economy;
        const acted = p.acted;

        const agendaRows = p.enacted.map(b => `<div class="agenda-row law">📜 ${b.name}</div>`).join('')
            + p.eos.map(o => `<div class="agenda-row eo ${o.struck ? 'struck' : ''}">${o.struck ? '⚖️' : '🖋️'} ${o.name}${o.struck ? ' — STRUCK DOWN' : ''}</div>`).join('')
            + p.scotus.map(s => `<div class="agenda-row scotus">🏛️ Supreme Court: ${s.pick}</div>`).join('');
        const logRows = p.log.slice(-4).reverse().map(l => `<div class="pres-log-line">${l}</div>`).join('');

        host.innerHTML = `
            <div class="pres-shell">
                <div class="pres-header ${partyClass}">
                    <div class="pres-title-row">
                        <div class="pres-seal">🦅</div>
                        <div>
                            <div class="pres-kicker">TERM ${p.term} · ${PS.quarterLabel(p.quarter)} · MONTH ${p.month} OF 48</div>
                            <h2>PRESIDENT ${gs.playerCandidate.name.toUpperCase()}</h2>
                        </div>
                        <div class="pres-portrait">${window.Portraits.html(gs.playerCandidate)}</div>
                    </div>
                    <div class="pres-record-links">
                        <button type="button" class="btn btn-sm" onclick="GameUI.openCareerRecord()">Career record</button>
                        <button type="button" class="btn btn-sm" onclick="GameUI.openCareerRecord('promises')">Track promises</button>
                    </div>
                    ${this.renderGoverningBriefing(p, gs)}
                    <div class="pres-stats">
                        <div class="pres-stat approval"><div class="pres-stat-val">${Math.round(p.approval)}%</div><div class="pres-stat-label">APPROVAL</div></div>
                        <div class="pres-stat"><div class="pres-stat-val">${e.gdp.toFixed(1)}%</div><div class="pres-stat-label">GDP</div></div>
                        <div class="pres-stat"><div class="pres-stat-val">${e.unemployment.toFixed(1)}%</div><div class="pres-stat-label">UNEMPLOYMENT</div></div>
                        <div class="pres-stat"><div class="pres-stat-val">${e.inflation.toFixed(1)}%</div><div class="pres-stat-label">INFLATION</div></div>
                        <div class="pres-stat"><div class="pres-stat-val">${p.congress.senateSeats}${p.congress.houseMajority ? ' · H✓' : ' · H✗'}</div><div class="pres-stat-label">SENATE · HOUSE</div></div>
                        <div class="pres-stat"><div class="pres-stat-val">${Number(p.capital.toFixed(1))}⭐</div><div class="pres-stat-label">CAPITAL</div></div>
                        <div class="pres-stat"><div class="pres-stat-val">${p.diplomaticStanding || 55}</div><div class="pres-stat-label">DIPLOMACY</div></div>
                        ${p.fiscal ? `<div class="pres-stat ${p.fiscal.debt > 130 ? 'debt-high' : ''}"><div class="pres-stat-val">${Math.round(p.fiscal.debt)}%</div><div class="pres-stat-label">NAT'L DEBT</div></div>` : ''}
                        <div class="pres-stat"><div class="pres-stat-val">${p.population.toFixed(1)}M</div><div class="pres-stat-label">POPULATION</div></div>
                        <div class="pres-stat stability-${p.stability.tier.toLowerCase()}"><div class="pres-stat-val">${Math.round(p.stability.score)}</div><div class="pres-stat-label">${p.stability.tier}</div></div>
                        <div class="pres-stat defcon-${p.world.defcon}"><div class="pres-stat-val">${p.world.defcon}</div><div class="pres-stat-label">DEFCON</div></div>
                    </div>
                    <details class="national-metrics"><summary>All national indicators</summary><div class="national-metrics-grid"><span>GDP growth: ${e.gdp.toFixed(1)}%</span><span>Inflation: ${e.inflation.toFixed(1)}%</span><span>Unemployment: ${e.unemployment.toFixed(1)}%</span><span>Senate: ${p.congress.senateSeats}/100</span><span>House: ${p.congress.houseSeats}/435</span><span>Debt: ${p.fiscal.debt.toFixed(1)}% GDP</span><span>Diplomacy: ${Math.round(p.diplomaticStanding)}/100</span><span>Stability: ${Math.round(p.stability.score)}/100 — ${p.stability.tier}</span><span>Infrastructure: ${Math.round(p.institutions.infrastructure)}/100</span><span>Health capacity: ${Math.round(p.institutions.health)}/100</span><span>Public trust: ${Math.round(p.institutions.trust)}/100</span></div></details>
                    ${p.fiscal && p.fiscal.shutdown ? `<div class="shutdown-banner">🚧 GOVERNMENT SHUTDOWN — approval falls each month until you reopen it.</div>` : ''}
                    ${p.fiscal && p.fiscal.ledger && p.fiscal.ledger.length ? `<div class="fiscal-ledger-strip"><strong>WHY DEBT MOVED</strong>${p.fiscal.ledger.slice(-3).reverse().map(x => `<span>${x.source}: ${x.delta >= 0 ? '+' : ''}${x.delta.toFixed(1)} → ${x.debtAfter.toFixed(1)}%</span>`).join('')}</div>` : ''}
                    ${p.fiscal?.budget ? `<details class="fiscal-ledger-strip budget"><summary>ANNUALIZED BUDGET · ${p.fiscal.budget.balance.toFixed(1)}% GDP balance</summary>${Object.entries(p.fiscal.budget).map(([key,value])=>`<span>${key}: ${value.toFixed(1)}%</span>`).join('')}<span>Each monthly flow is 1/12 of the annual rate.</span></details>` : ''}
                    ${(() => {
                        const eff = window.PresidencySystem.cabinetEffects();
                        const chips = [];
                        if (eff.crisisBonus > 0) chips.push(`🛡️ Security team +${Math.round(eff.crisisBonus * 100)}% crisis odds`);
                        if (eff.econBias > 0.01) chips.push('💵 Treasury steadies growth');
                        if (eff.econBias < -0.01) chips.push('💵 Weak Treasury drags on growth');
                        if (eff.billBonus) chips.push('🗂️ Elite chief of staff: +5% bill odds');
                        if (eff.leakRisk) chips.push('🕳️ Disloyal cabinet — leak risk');
                        if (p.administration) chips.push(`🏛️ Administration unity ${p.administration.unity}%`);
                        const hot = window.PresidencySystem._liveScandals().sort((a, b) => b.heat - a.heat)[0];
                        if (hot) chips.push(`<span class="scandal-chip">🚨 ${hot.title} — heat ${hot.heat}${hot.coverup ? ' ↑ COVER-UP' : ''}</span>`);
                        if (p.impeached) chips.push('⚖️ Impeached — acquitted');
                        return chips.length ? `<div class="cab-fx-row">${chips.map(c => `<span class="cab-fx">${c}</span>`).join('')}</div>` : '';
                    })()}
                    ${p.signature ? `
                    <div class="sig-progress-row ${p.signature.done ? 'done' : ''}">
                        <span class="sig-progress-label">${p.signature.icon} ${p.signature.name}${p.signature.done ? ' — ACHIEVED 🏆' : ''}</span>
                        <div class="sig-progress-bar"><div class="sig-progress-fill" style="width:${Math.round(p.signature.progress / p.signature.target * 100)}%"></div></div>
                        <span class="sig-progress-pct">${p.signature.progress}/${p.signature.target}</span>
                    </div><p class="signature-requirement">${PS.SIGNATURES.find(s=>s.id===p.signature.id)?.blurb || ''}${p.signature.funded?` Research funding: ${p.signature.fundedMonths||0}/18 months.`:''}${p.signature.id==='balance'?` Balanced months: ${p.fiscal.balancedMonths||0}/12.`:''}</p>` : ''}
                </div>
                ${this.renderWarBanner(p)}
                <div class="pres-body">
                    <div class="pres-actions">
                        ${p.collapse.active ? this.renderCollapseActions(p, acted) : PS.atWar() ? this.renderWarActions(p, acted) : `
                        <div class="panel-section-title">${acted ? 'THIS MONTH’S MOVE IS MADE' : 'OPTIONAL MAJOR MOVE THIS MONTH'}</div>
                        <button class="btn action-btn" ${acted ? 'disabled' : ''} onclick="GameUI.showBillPicker()">
                            <span class="action-icon">📜</span>
                            <span class="action-copy"><span class="action-label">Push Legislation</span><span class="action-desc">Spend capital to move a bill through Congress. Legacy lives here.</span></span>
                        </button>
                        <button class="btn action-btn" ${acted ? 'disabled' : ''} onclick="GameUI.showEOPicker()">
                            <span class="action-icon">🖋️</span>
                            <span class="action-copy"><span class="action-label">Executive Order</span><span class="action-desc">Instant action, no Congress — but the courts get a vote later.</span></span>
                        </button>
                        <button class="btn action-btn" ${acted ? 'disabled' : ''} onclick="GameUI.doPresidencyAct('barnstorm')">
                            <span class="action-icon">📢</span>
                            <span class="action-copy"><span class="action-label">Barnstorm the Country</span><span class="action-desc">Sell the agenda at home. Approval and capital tick up.</span></span>
                        </button>
                        <button class="btn action-btn" ${acted ? 'disabled' : ''} onclick="GameUI.doPresidencyAct('diplomacy')">
                            <span class="action-icon">🌍</span>
                            <span class="action-copy"><span class="action-label">Foreign Tour</span><span class="action-desc">Warm alliances (+8 diplomacy) — softens the next crisis and widens any wartime coalition.</span></span>
                        </button>
                        ${p.signature && !p.signature.done ? `
                        <button class="btn action-btn initiative-btn" ${acted ? 'disabled' : ''} onclick="GameUI.doPresidencyAct('initiative')">
                            <span class="action-icon">${p.signature.icon}</span>
                            <span class="action-copy"><span class="action-label">Advance: ${p.signature.name}</span><span class="action-desc">Use this month’s major move and 1⭐ to organize delivery. Measurable outcomes still determine success.</span></span>
                        </button>` : ''}
                        ${p.fiscal && p.fiscal.shutdown ? `
                        <button class="btn action-btn reopen-btn" ${acted ? 'disabled' : ''} onclick="GameUI.doPresidencyAct('reopen')">
                            <span class="action-icon">🔑</span>
                            <span class="action-copy"><span class="action-label">Reopen the Government</span><span class="action-desc">End the shutdown — costs 2⭐ and a small debt bump, but stops the approval bleed.</span></span>
                        </button>` : ''}
                        <button class="btn action-btn war-declare-btn" ${acted ? 'disabled' : ''} onclick="GameUI.showWarRoom()">
                            <span class="action-icon">⚔️</span>
                            <span class="action-copy"><span class="action-label">War Powers</span><span class="action-desc">Take the nation to war. History is made and unmade here.</span></span>
                        </button>
                        <button class="btn action-btn situation-btn" onclick="GameUI.openSituationRoom()">
                            <span class="action-icon">🌐</span>
                            <span class="action-copy"><span class="action-label">Situation Room</span><span class="action-desc">Diplomacy, alliances, sanctions, deployments, intelligence, and DEFCON.</span></span>
                        </button>`}
                        <button class="btn btn-primary btn-lg pres-end-quarter" onclick="GameUI.endPresidencyQuarter()"><span class="pres-advance-date" aria-hidden="true">${window.Simulation.label(p)}</span>${p.pendingEvent?'RESOLVE BRIEFING →':acted?'ADVANCE MONTH →':'MAINTAIN COURSE →'}</button>
                        <div class="btn-group">${[3,6,12].map(n=>`<button class="btn btn-sm" onclick="GameUI.fastForwardMonths(${n})">+${n} months</button>`).join('')}</div>
                        <p class="text-muted">Fast-forward pauses for decisions, wars, and campaign weeks.</p>
                        ${gs.concurrentCampaign&&!gs.electionResult?'<button class="btn" onclick="GameUI.returnToCampaign()">RETURN TO CAMPAIGN</button>':''}
                    </div>
                    <div class="pres-agenda">
                        <div class="panel-section-title">YOUR RECORD</div>
                        ${agendaRows || '<div class="text-muted" style="font-size:0.85rem;">Nothing signed yet. The clock is running.</div>'}
                        <div class="panel-section-title" style="margin-top:14px;">THE LOG</div>
                        ${logRows}
                        ${this.renderPolicyDelivery(p)}
                        ${this.renderMonthlyBriefings(p)}
                    </div>
                </div>
            </div>`;
    },

    renderPolicyDelivery(p) {
        if (!p.policies || !p.policies.length) return '';
        const system = window.PresidencySystem;
        const render = policy => {
            const summary = system.policySummary(p, policy);
            const bill = system.BILLS.find(item=>item.id === policy.id);
            const name = this.escapeHtml(policy.name);
            const progress = `${summary.implementation}/${summary.target}`;
            const coverage = summary.coverage === null ? 'Reach unrecorded' : `${summary.coverage}% beneficiary reach`;
            return `<div class="policy-delivery">
                <div><span>${name}</span><strong>${summary.status}</strong></div>
                <div class="policy-bar" role="progressbar" aria-label="${name} implementation" aria-valuemin="0" aria-valuenow="${summary.implementation}" aria-valuemax="${summary.target}"><i style="width:${100 * summary.implementation / summary.target}%"></i></div>
                <p>${progress} implemented · ${coverage}</p>
                <p>${this.policyFundingLabel(summary.annualFunding)}${summary.etaMonths !== null ? ` · ~${summary.etaMonths} months left` : ''}</p>
                ${summary.delivered || !bill ? '' : `<button class="btn btn-sm" type="button" aria-label="Review ${name} delivery" onclick="GameUI.showPolicyReview('${bill.id}')">Review delivery</button>`}
            </div>`;
        };
        const active = p.policies.filter(policy=>!policy.effectsApplied);
        const delivered = p.policies.filter(policy=>policy.effectsApplied);
        return `<section aria-label="Policy delivery">
            <div class="panel-section-title">Policy delivery</div>
            ${active.map(render).join('')}
            ${delivered.length ? `<details><summary>Delivered programs (${delivered.length})</summary>${delivered.map(render).join('')}</details>` : ''}
        </section>`;
    },

    policyFundingLabel(annualFunding) {
        if (!annualFunding) return 'No recurring budget impact';
        return `${Math.abs(annualFunding).toFixed(2)}% GDP annual ${annualFunding < 0 ? 'savings' : 'cost'}`;
    },

    policyForecastText(summary) {
        const funding = this.policyFundingLabel(summary.annualFunding);
        if (summary.status === 'SUSPENDED') return `${funding} · implementation paused`;
        const reach = summary.projectedCoverage === null ? '' : ` · ${summary.projectedCoverage}% projected reach`;
        const risk = summary.risk === null ? '' : ` · delivery risk ${summary.risk}/100`;
        return `${funding} · ~${summary.etaMonths} months at current capacity${reach}${risk}`;
    },

    showPolicyReview(policyId) {
        const p = window.GameEngine.state.presidency;
        const system = window.PresidencySystem;
        const bill = system.BILLS.find(item=>item.id === policyId);
        const policy = p?.policies.find(item=>item.id === bill?.id);
        if (!bill || !policy || policy.effectsApplied) return;
        const current = system.policySummary(p, policy);
        const options = system.policyOptions(p, policy);
        const blocker = p.pendingEvent ? 'Resolve the current briefing before taking another action.'
            : p.acted ? 'You already used this month’s major action.' : '';
        this.showModal(`Delivery review · ${policy.name}`, `
            <p>${current.planLabel} · ${current.implementation}/${current.target} implemented</p>
            <p class="text-muted">${this.policyForecastText(current)}</p>
            <p>${blocker || 'Any change uses this month’s major action.'}</p>
            <div class="interview-answers policy-review-options">${options.map(option=>`
                <button class="btn interview-answer" type="button" ${option.disabled ? 'disabled' : ''} onclick="GameUI.doPresidencyAct('policy',{policyId:'${bill.id}',choiceId:'${option.id}'})">
                    <span class="policy-review-label"><strong>${option.label}</strong><span>${option.capital} capital</span></span>
                    <small>${option.description}</small>
                    <span class="policy-review-forecast">${this.policyForecastText(option.forecast)}</span>
                </button>`).join('')}</div>`);
    },

    renderGoverningBriefing(p, gs) {
        const schedule = window.Simulation.deadlines(p).slice(0, 3);
        const changes = p.monthlyChange;
        const delta = (n, suffix) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}${suffix}`;
        const receipts = (p.receipts || []).slice(-3).reverse();
        const status = p.pendingEvent ? 'A required briefing is waiting.'
            : gs.concurrentCampaign && !gs.electionResult && !gs.countryMonthDue ? 'The next campaign week is due.'
            : p.acted ? 'The major action is recorded. Advance when ready.'
            : 'One major action is available this month.';
        return `<section class="pres-briefing" aria-label="Governing briefing">
            <h3>Governing briefing</h3>
            <p>${status}</p>
            ${changes ? `<p><strong>${changes.date} changes</strong> · Approval ${delta(changes.approval,' pts')} · Growth ${delta(changes.gdp,' pts')} · Debt/GDP ${delta(changes.debt,' pts')}</p>` : ''}
            ${schedule.length ? `<ul class="pres-deadlines" aria-label="Upcoming business">${schedule.map(item=>`<li><strong>${window.Simulation.label({...p, month:item.month})}</strong> · ${item.label}</li>`).join('')}</ul>` : ''}
            ${receipts.length ? `<details class="pres-receipt"><summary>Latest decision · ${receipts[0].title}</summary>${receipts.map(receipt=>`<p><strong>${receipt.title}</strong> · ${receipt.date}<br>${receipt.detail}</p>`).join('')}</details>` : ''}
        </section>`;
    },

    renderMonthlyBriefings(p) {
        const rows = p.calendar && p.calendar.monthlyBriefings ? p.calendar.monthlyBriefings.slice(-3) : [];
        if (!rows.length) return '';
        return `<div class="panel-section-title" style="margin-top:14px;">LAST THREE MONTHS</div>${rows.map(row => `
            <div class="monthly-brief"><strong>${row.month}</strong><span>${row.headline}</span><em>DEFCON ${row.defcon}</em></div>`).join('')}`;
    },

    renderCollapseActions(p, acted) {
        return `<div class="collapse-banner"><strong>CONTINUITY CRISIS</strong><span>Recovery ${p.collapse.recovery}/100 · Infrastructure ${Math.round(p.institutions.infrastructure)} · Health ${Math.round(p.institutions.health)}</span></div>
            <div class="panel-section-title">CHOOSE A SURVIVAL PRIORITY</div>
            <button class="btn action-btn collapse-action" ${acted ? 'disabled' : ''} onclick="GameUI.doPresidencyAct('relief')"><span class="action-icon">🏥</span><span class="action-copy"><span class="action-label">National Relief Surge</span><span class="action-desc">Prioritize food, medicine, shelter, and displaced Americans.</span></span></button>
            <button class="btn action-btn collapse-action" ${acted ? 'disabled' : ''} onclick="GameUI.doPresidencyAct('continuity')"><span class="action-icon">🏛️</span><span class="action-copy"><span class="action-label">Restore Constitutional Authority</span><span class="action-desc">Reconnect governors, courts, Congress, and the chain of command.</span></span></button>
            <button class="btn action-btn collapse-action" ${acted ? 'disabled' : ''} onclick="GameUI.doPresidencyAct('rebuild')"><span class="action-icon">⚡</span><span class="action-copy"><span class="action-label">Rebuild Critical Infrastructure</span><span class="action-desc">Restore power, water, transport, and communications.</span></span></button>`;
    },

    openSituationRoom() {
        if (!window.GameEngine.state || !window.GameEngine.state.presidency) return;
        window.WorldSystem.ensureState();
        this.showScreen('situation');
        this.renderSituationRoom();
    },

    closeSituationRoom() {
        this.showScreen('presidency');
        this.renderPresidency();
    },

    selectWorldNation(id, fromPicker=false) {
        if (!window.WorldSystem.getNation(id)) return;
        this.selectedWorldNation = id;
        this.renderSituationRoom();
        if (fromPicker) document.getElementById('world-country-search')?.focus({ preventScroll:true });
        else document.getElementById('world-dossier-title')?.focus({ preventScroll:true });
    },

    selectWorldRegion(view) {
        this.worldView = view;
        const map = document.querySelector('.world-map');
        map?.setAttribute('viewBox',view);
        document.querySelectorAll('[data-world-view]').forEach(button =>
            button.setAttribute('aria-pressed', String(button.dataset.worldView === view)));
    },

    adjustWorldView(action) {
        let [x,y,w,h]=(this.worldView||'0 0 100 42').split(' ').map(Number);
        const factor=action==='in'?.75:action==='out'?4/3:1;
        const nw=Math.max(12,Math.min(100,w*factor)),nh=Math.max(5,Math.min(42,h*factor));
        x+=(w-nw)/2;y+=(h-nh)/2;w=nw;h=nh;
        if(action==='left')x-=w*.2;if(action==='right')x+=w*.2;
        if(action==='up')y-=h*.2;if(action==='down')y+=h*.2;
        x=Math.max(0,Math.min(100-w,x));y=Math.max(0,Math.min(42-h,y));
        this.worldView=[x,y,w,h].map(n=>Number(n.toFixed(3))).join(' ');
        this.selectWorldRegion(this.worldView);
    },

    renderSituationRoom() {
        const host = document.getElementById('situation-content');
        const p = window.GameEngine.state.presidency;
        const WS = window.WorldSystem;
        const world = WS.ensureState();
        if (!host || !world) return;
        const selected = WS.getNation(this.selectedWorldNation) || WS.NATIONS[0];
        const selectedState = world.nations[selected.id];
        const nodes = WS.NATIONS.map(n => {
            const s = world.nations[n.id];
            const cls = s.relation >= 45 ? 'ally' : s.relation <= -35 ? 'hostile' : 'neutral';
            const radius = .55 + n.strength / 180;
            return `<g class="world-node ${cls} ${n.id === selected.id ? 'selected' : ''}" onclick="GameUI.selectWorldNation('${n.id}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();GameUI.selectWorldNation('${n.id}')}" tabindex="0" role="button" aria-label="${n.name}" aria-pressed="${n.id === selected.id}" aria-controls="world-dossier">
                <circle cx="${n.x}" cy="${n.y}" r="${radius}"></circle><text class="world-flag" x="${n.x}" y="${n.y - radius - 1.1}">${n.flag}</text><text class="world-country-label" x="${n.x}" y="${n.y + radius + 2.5}">${n.name}</text>${s.deployed ? `<path class="deployment-marker" d="M${n.x-1.6},${n.y+3} h3.2 l-1.6,2 z"></path>` : ''}</g>`;
        }).join('');
        const activeConflicts = world.conflicts.filter(c => !c.resolved).length;
        host.innerHTML = `<div class="sit-shell">
            <header class="sit-header"><button class="btn btn-sm" onclick="GameUI.closeSituationRoom()">← OVAL OFFICE</button><div><div class="sit-kicker">WHITE HOUSE SITUATION ROOM</div><h2>GLOBAL COMMAND AUTHORITY</h2></div><div class="defcon-badge defcon-${world.defcon}"><span>DEFCON</span><strong>${world.defcon}</strong></div></header>
            <div class="sit-status"><span>GLOBAL TENSION <strong>${Math.round(world.globalTension)}</strong></span><span>ACTIVE CONFLICTS <strong>${activeConflicts}</strong></span><span>DIPLOMATIC STANDING <strong>${Math.round(p.diplomaticStanding)}</strong></span><span>MONTHLY MOVE <strong>${p.acted ? 'USED' : 'AVAILABLE'}</strong></span></div>
            <main class="sit-grid"><section class="world-map-wrap"><div class="world-map-title"><strong>GLOBAL STRATEGIC PICTURE</strong><span>Natural Earth boundaries · major nations, U.S. allies and adversaries · fictional strategic scores</span></div>
                <div class="world-tools world-picker"><label for="world-country-search">Country</label><select id="world-country-search" aria-controls="world-dossier" onchange="GameUI.selectWorldNation(this.value,true)">${WS.NATIONS.slice().sort((a,b)=>a.name.localeCompare(b.name)).map(n=>`<option value="${n.id}" ${selected.id===n.id?'selected':''}>${n.name}</option>`).join('')}</select></div>
                <div class="world-tools world-regions" role="group" aria-label="Map regions">${[['World','0 0 100 42'],['Europe','44 4 22 14'],['Asia','62 6 38 25'],['Americas','0 0 46 42']].map(([name,view])=>`<button class="btn btn-sm" data-world-view="${view}" aria-pressed="${(this.worldView || '0 0 100 42') === view}" onclick="GameUI.selectWorldRegion('${view}')">${name}</button>`).join('')}</div>
                <div class="world-tools map-navigation" role="group" aria-label="Map navigation">${[['in','Zoom in','+'],['out','Zoom out','−'],['left','Pan west','←'],['right','Pan east','→'],['up','Pan north','↑'],['down','Pan south','↓']].map(([action,label,symbol])=>`<button class="btn btn-sm" aria-label="${label}" onclick="GameUI.adjustWorldView('${action}')">${symbol}</button>`).join('')}<small>Largest by population (2019 reference), plus strategic partners and adversaries.</small></div>
                <svg class="world-map" viewBox="${this.worldView || '0 0 100 42'}" aria-label="Strategic world map">
                <defs><linearGradient id="ocean" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#102b45"/><stop offset="1" stop-color="#07121e"/></linearGradient></defs><rect width="100" height="100" fill="url(#ocean)"></rect>
                <path class="map-gridline" d="M0 20H100M0 40H100M0 60H100M0 80H100M20 0V100M40 0V100M60 0V100M80 0V100"></path>${WS.LAND_PATHS.map(d => `<path class="continent" d="${d}"></path>`).join('')}
                <g class="usa-home"><circle cx="${WS.home?.x || 24}" cy="${WS.home?.y || 30}" r="1.2"></circle><text x="${WS.home?.x || 24}" y="${(WS.home?.y || 30)+3}">UNITED STATES</text></g>${nodes}</svg>
                <div class="map-legend"><span class="ally">ALLY / PARTNER</span><span class="neutral">NONALIGNED</span><span class="hostile">HOSTILE</span><span>▲ U.S. DEPLOYMENT</span></div></section>
                <aside class="nation-dossier" id="world-dossier" aria-labelledby="world-dossier-title"><div class="dossier-flag" aria-hidden="true">${selected.flag}</div><div class="dossier-kicker">COUNTRY DOSSIER</div><h3 id="world-dossier-title" tabindex="-1">${selected.name}</h3><p class="text-muted">Population reference: ${(selected.population/1e6).toFixed(1)}M (${selected.populationYear})</p>
                    <div class="dossier-stats"><div><span>RELATIONS</span><strong>${Math.round(selectedState.relation)}</strong></div><div><span>TENSION</span><strong>${Math.round(selectedState.tension)}</strong></div><div><span>MILITARY</span><strong>${selected.strength}</strong></div><div><span>ECONOMY</span><strong>${selected.economy}</strong></div><div><span>INTEL</span><strong>${selectedState.intelligence}%</strong></div><div><span>STATUS</span><strong>${selectedState.allied ? 'PARTNER' : 'UNALIGNED'}</strong></div></div>
                    <div class="dossier-tags">${selected.nuclear ? '<span class="nuclear-tag">☢ NUCLEAR POWER</span>' : ''}${selected.treaty ? `<span>${selected.treaty}</span>` : ''}${selectedState.sanctions ? `<span>SANCTIONS ×${selectedState.sanctions}</span>` : ''}</div>
                    ${this.renderForeignAffairsActions(p, selected, selectedState)}
                    ${selected.nuclear && world.defcon <= 2 ? `<button class="btn nuclear-order" onclick="GameUI.confirmNuclearLaunch('${selected.id}')">☢ AUTHORIZE NUCLEAR STRIKE</button>` : ''}
                </aside></main>
            <section class="sit-feed"><div class="panel-section-title">INTELLIGENCE FEED</div>${(p.calendar.monthlyBriefings || []).slice(-5).reverse().map(x => `<div><strong>${x.month}</strong><span>${x.headline}</span></div>`).join('') || '<div><span>Awaiting the first monthly intelligence estimate.</span></div>'}</section>
        </div>`;
    },

    doWorldAction(type, nationId) {
        const result = window.WorldSystem.act(type, nationId);
        if (!result) return;
        if (!result.ok) { this.showToast(result.reason, 'warning'); return; }
        this.showToast(result.summary, 'success');
        this.renderSituationRoom();
        this.autoSave();
    },
    renderForeignAffairsActions(p, nation, state) {
        const world = window.WorldSystem;
        const actions = [['summit','Summit'], ['aid','Aid'],
            ['sanction','Sanction'], ['deploy',state.deployed ? 'Stand down' : 'Deploy'], ['ally','Security pact']];
        const incident = p.world.flashpoints.find(item=>!item.resolved && item.nations.includes(nation.id));
        const commonBlock = world.actionBlocker('summit', nation.id, p);
        const pactBlock = !commonBlock && world.actionBlocker('ally', nation.id, p);
        return `${incident ? `<p class="crisis-text"><strong>Open incident</strong> · ${incident.title}. A summit can resolve it when bilateral tensions ease.</p>` : ''}
            <div class="sit-actions">${actions.map(([id,label])=>`<button class="btn btn-sm" ${world.actionBlocker(id,nation.id,p) ? 'disabled' : ''} onclick="GameUI.doWorldAction('${id}','${nation.id}')">${label}</button>`).join('')}</div>
            ${commonBlock || pactBlock ? `<p class="text-muted">${commonBlock || pactBlock}</p>` : ''}
            <p class="text-muted">Aid adds 0.4 debt points. A security pact costs 1 political capital.</p>`;
    },

    confirmNuclearLaunch(nationId) {
        const nation = window.WorldSystem.getNation(nationId);
        this.showModal('☢ NATIONAL COMMAND AUTHORITY', `<div class="nuclear-confirm"><div class="iv-tier bad">THIS ORDER CANNOT BE RECALLED</div><p>A strike on <strong>${nation.name}</strong> may trigger a retaliatory exchange, kill tens of millions of Americans, destroy institutions, and begin a continuity crisis.</p><p class="text-muted">Nuclear use is available only at DEFCON 1 or 2. It is a game action, not a prediction or endorsement.</p><button class="btn nuclear-order" onclick="GameUI.executeNuclearLaunch('${nationId}')">AUTHENTICATE AND LAUNCH</button><button class="btn" onclick="GameUI.closeModal()">CANCEL</button></div>`);
    },

    escapeHtml(value) {
        return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    },

    renderExchangeMap() {
        const world=window.GameEngine.state.presidency?.world,exchange=world?.lastExchange;
        if(!exchange) return '';
        const target=window.WorldSystem.getNation(exchange.nationId),home=window.WorldSystem.home;
        const curve=`M${home.x},${home.y} Q${(home.x+target.x)/2},0 ${target.x},${target.y}`;
        return `<svg class="exchange-map" viewBox="0 0 100 42" role="img" aria-label="Stylized strategic exchange between the United States and ${this.escapeHtml(target.name)}"><g fill="#334457" stroke="#121e30" stroke-width=".12">${window.WorldSystem.LAND_PATHS.map(d=>`<path d="${d}"/>`).join('')}</g><path class="exchange-path" d="${curve}" fill="none" stroke="#ffb36b" stroke-width=".65"/><circle cx="${target.x}" cy="${target.y}" r="1.4" fill="#e65d56"/>${exchange.retaliated?`<path class="exchange-path retaliation" d="M${target.x},${target.y} Q${(home.x+target.x)/2},42 ${home.x},${home.y}" fill="none" stroke="#e65d56" stroke-width=".65"/>`:''}<circle cx="${home.x}" cy="${home.y}" r="1.4" fill="#ffb36b"/></svg>`;
    },

    executeNuclearLaunch(nationId) {
        const result = window.WorldSystem.launchNuclear(nationId);
        if (!result) { this.closeModal(); return; }
        this.closeModal();
        this.showModal('☢ STRATEGIC EXCHANGE', `<div style="text-align:center"><div class="iv-tier bad">${result.retaliated ? 'RETALIATION DETECTED' : 'LIMITED EXCHANGE'}</div>${this.renderExchangeMap()}<p><strong>${result.killed} million Americans killed.</strong></p><p class="text-muted">Population remaining: ${result.population.toFixed(1)} million. ${result.continues?'The presidency continues into emergency governance.':'No population survives; this career has ended.'}</p><button class="btn btn-primary" onclick="GameUI.closeModal(); GameUI.closeSituationRoom();">ENTER THE AFTERMATH</button></div>`);
        this.autoSave();
    },

    doPresidencyAct(type, payload) {
        const result = window.PresidencySystem.act(type, payload || {});
        if (!result) return;
        this.closeModal();
        if (result.type === 'initiative' && result.done) {
            this.showToast(`${result.signature.name} achieved.`, 'success');
        } else if (result.type === 'reopen') {
            this.showToast('Government reopened.', 'success');
        } else if (result.move) {
            this.showToast(result.move.text, 'success');
        }
        this.renderPresidency();
        this.autoSave();
    },

    showBillPicker() {
        const PS = window.PresidencySystem;
        const p = window.GameEngine.state.presidency;
        const bills = PS.availableBills();
        if (!bills.length) { this.showToast('No bills left on the shelf', 'info'); return; }
        const cards = bills.map(b => `
            <div class="bill-card">
                <div class="bill-name">${b.name} <span class="bill-issue">${b.issue.toUpperCase()}</span></div>
                <div class="bill-desc">${b.desc}</div>
                <div class="bill-odds">Base odds: <strong>${PS.billOdds(b, 0)}%</strong> · Cost ${b.cost}⭐ · ${b.spend < 0 ? `<span class="bill-savings">cuts debt up to ${Math.abs(b.spend)} points</span>` : `<span class="bill-cost-debt">debt +${b.spend} points</span>`}</div>
                ${(() => { const w = PS.whipCount(b, 0); return `<div class="whip-count"><span>HOUSE ${w.house.low}–${w.house.high} / ${w.house.needed}</span><span>SENATE ${w.senate.low}–${w.senate.high} / ${w.senate.needed}</span></div>`; })()}
                <div class="bill-rollout">
                    <label for="rollout-${b.id}">Rollout plan <span class="sr-only">for ${b.name}</span></label>
                    <select id="rollout-${b.id}" aria-describedby="rollout-forecast-${b.id}" onchange="GameUI.updateRolloutForecast('${b.id}',this.value)">
                        ${Object.entries(PS.ROLLOUT_PLANS).map(([id,plan])=>`<option value="${id}">${plan.label}</option>`).join('')}
                    </select>
                    <p id="rollout-forecast-${b.id}" aria-live="polite">${this.policyForecastText(PS.previewRollout(p,b,'standard'))}</p>
                </div>
                <div class="bill-actions">
                    <button class="btn btn-sm btn-primary" ${p.capital>=b.cost?'':'disabled'} onclick="GameUI.submitBill('${b.id}',0)">PUSH IT (${b.cost}⭐)</button>
                    <button class="btn btn-sm" ${p.capital >= b.cost+2 ? '' : 'disabled'} onclick="GameUI.submitBill('${b.id}',2)">TWIST ARMS (${b.cost+2}⭐ → ${PS.billOdds(b, 2)}%)</button>
                </div>
            </div>`).join('');
        this.showModal('📜 The Legislative Calendar', `
            <p class="text-muted" style="margin-bottom:10px;">Senate: <strong>${p.congress.senateSeats}</strong> seats · House: <strong>${p.congress.houseMajority ? 'MAJORITY' : 'MINORITY'}</strong> · Capital: <strong>${Number(p.capital.toFixed(1))}⭐</strong></p>
            <p class="text-muted">Choose how to fund delivery before sending a bill to the floor. Rollout affects the program once signed.</p>
            <div class="bill-list">${cards}</div>`);
    },

    updateRolloutForecast(billId, planId) {
        const system = window.PresidencySystem;
        const bill = system.BILLS.find(item=>item.id === billId);
        const p = window.GameEngine.state.presidency;
        const target = document.getElementById(`rollout-forecast-${billId}`);
        const forecast = bill && system.previewRollout(p, bill, planId);
        if (target && forecast) target.textContent = this.policyForecastText(forecast);
    },

    submitBill(billId, extraCapital) {
        const rolloutId = document.getElementById(`rollout-${billId}`)?.value || 'standard';
        this.doPresidencyAct('bill', {billId, extraCapital, rolloutId});
    },

    showEOPicker() {
        const eos = window.PresidencySystem.availableEOs();
        if (!eos.length) { this.showToast('You\'ve signed every order on the desk', 'info'); return; }
        const cards = eos.map(e => `
            <div class="bill-card">
                <div class="bill-name">${e.name}</div>
                <div class="bill-desc">${e.desc}</div>
                <div class="bill-actions"><button class="btn btn-sm btn-primary" onclick="GameUI.doPresidencyAct('eo', { eoId: '${e.id}' })">SIGN IT</button></div>
            </div>`).join('');
        this.showModal('🖋️ Executive Orders', `
            <p class="text-muted" style="margin-bottom:10px;">No Congress required — but standing orders face judicial review each month.</p>
            <div class="bill-list">${cards}</div>`);
    },

    openGoverning() { this.closeModal(); this.showScreen('presidency'); this.renderPresidency(); this.autoSave(); },

    showNarrative(entry) {
        const gs = window.GameEngine.state;
        const view = window.NarrativeDirector.view(entry, gs);
        if (!view) return;
        const {arc, title, description, choices} = view;
        gs.narrative=gs.narrative || {arcs:{},history:[]};gs.narrative.pending=entry;
        this.showModal(`${arc.title} · ${entry.stage+1}/${arc.nodes.length}`,
            `<h3>${title}</h3><p>${description}</p>${choices.map((choice,i)=>`<button class="btn interview-answer" onclick="GameUI.resolveNarrative(${i})">${choice[0]}</button>`).join('')}`);
        this.autoSave();
    },

    resolveNarrative(index) {
        const gs=window.GameEngine.state, entry=gs.narrative?.pending;
        const result=window.NarrativeDirector.resolve(entry,index);if(!result.ok)return;
        this.closeModal();
        if (entry.phase === 'presidency') this.afterPresidencyEvent();
        else this.renderGameScreen();
        this.autoSave();
    },

    returnToCampaign() {
        const gs=window.GameEngine.state;
        if (gs.presidency.pendingEvent) { this.endPresidencyQuarter(); return; }
        this.closeModal(); this.showScreen('game'); this.renderGameScreen(); this.autoSave();
    },

    fastForwardMonths(count) {
        const result=window.Simulation.advanceTo(count);
        this.renderPresidency(); this.autoSave();
        this.showToast(`Advanced ${result.advanced || 0} month(s).`,'info');
        if (result.event?.kind!=='advanced') this.endPresidencyQuarter();
    },

    endPresidencyQuarter() {
        const event = window.PresidencySystem.endQuarter();
        if (!event) return;
        const p = window.GameEngine.state.presidency;
        this.autoSave();
        if (event.kind==='narrative') {this.showNarrative(event.entry);return;}
        if (event.kind==='advanced') { this.renderPresidency(); this.autoSave(); return; }
        if (event.kind==='campaign_due') { this.returnToCampaign(); return; }
        if (event.kind==='reelection') {
            this.showModal('THE 2032 CAMPAIGN', '<p>Your 24-week campaign begins now. You remain president: monthly budgets, wars, and policy implementation continue.</p><button class="btn btn-primary" onclick="GameUI.closeModal();GameUI.runForReelection()">LAUNCH RE-ELECTION CAMPAIGN</button>');
            return;
        }
        if (event.kind === 'warbattle') {
            this.showWarBattle(event.result);
        } else if (event.kind === 'surprisewar') {
            const w = p.war;
            this.showModal('🚨 THE NATION IS ATTACKED', `
                <div style="text-align:center;">
                    <div class="iv-tier bad">${w.adversary.flag} DECLARES WAR</div>
                    <p class="text-muted">${window.WarSystem.getAdversary(w.adversaryId).scenario} You had no choice in this war — but you will choose how it ends.</p>
                    <div class="war-declare-summary">
                        <div>🇺🇸 Your bloc strength: <strong>${w.ourStrength}</strong> (${w.withUs.length} ${w.withUs.length === 1 ? 'ally' : 'allies'})</div>
                        <div>${w.adversary.flag} Enemy bloc strength: <strong>${w.enemyStrength}</strong></div>
                        <div>Opening momentum: <strong>${w.momentum}/100</strong></div>
                    </div>
                    <button class="btn btn-primary" onclick="GameUI.closeModal(); GameUI.finishWarThenAdvance();">TO THE SITUATION ROOM</button>
                </div>`);
        } else if (event.kind === 'crisis') {
            const crisis = window.PresidencySystem.CRISES.find(c => c.id === event.id);
            const choices = crisis.choices.map((c, i) =>
                `<button class="btn interview-answer" onclick="GameUI.resolvePresidencyCrisis(${i})">${c.text} <span class="crisis-tag">${Math.round(window.PresidencySystem.crisisOdds(p,c)*100)}% forecast · ${c.tag}</span></button>`).join('');
            this.showModal(`🚨 ${crisis.title}`, `
                <div class="crisis-stage">
                    <p class="crisis-text">${crisis.text}</p>
                    ${event.sequelText ? `<p class="crisis-sequel">${event.sequelText}</p>` : ''}
                    <div class="interview-answers">${choices}</div>
                </div>`);
        } else if (event.kind === 'scotus') {
            this.showModal('🏛️ A SUPREME COURT SEAT OPENS', `
                <div class="crisis-stage">
                    <p class="crisis-text">A justice announces retirement. This appointment outlives everything else you do. Your counsel brings three shortlists:</p>
                    <div class="interview-answers">
                        <button class="btn interview-answer" onclick="GameUI.appointPresidencyJustice(0)">The young ideologue — the base is euphoric, the hearing is war</button>
                        <button class="btn interview-answer" onclick="GameUI.appointPresidencyJustice(1)">The consensus moderate — confirmed comfortably, remembered mildly</button>
                        <button class="btn interview-answer" onclick="GameUI.appointPresidencyJustice(2)">The historic first — the country remembers, moderate fight</button>
                    </div>
                </div>`);
        } else if (event.kind === 'sotu') {
            this.showSotu();
        } else if (event.kind === 'scandal') {
            const def = window.PresidencySystem.PRES_SCANDALS.find(s => s.id === event.id);
            const choices = window.PresidencySystem.SCANDAL_RESPONSES.map((r, i) =>
                `<button class="btn interview-answer" onclick="GameUI.resolvePresidencyScandal(${i})">${r.label} <span class="crisis-tag">${r.tag}</span></button>`).join('');
            this.showModal(`🚨 SCANDAL: ${def.title}`, `
                <div class="crisis-stage">
                    <div class="scandal-type">${def.type}</div>
                    <p class="crisis-text">${def.text}</p>
                    <div class="interview-answers">${choices}</div>
                </div>`);
        } else if (event.kind === 'impeachment') {
            this.showImpeachment();
        } else if (event.kind === 'budget') {
            const p2 = window.GameEngine.state.presidency;
            const choices = window.PresidencySystem.BUDGET_CHOICES.map((c, i) => {
                const quote = window.PresidencySystem.previewBudget(p2, i);
                return `<button class="btn interview-answer" ${p2.capital < quote.capital ? 'disabled' : ''} onclick="GameUI.resolveBudget(${i})">${c.label} <span class="crisis-tag">${quote.capital} capital · ${Math.round(quote.chance * 100)}% chance · ${quote.balance.toFixed(1)}% balance if passed</span><small>${c.desc}</small></button>`;
            }).join('');
            this.showModal('💰 THE BUDGET DEADLINE', `
                <div class="crisis-stage">
                    <p class="crisis-text">Appropriations expire at midnight and the debt ceiling is looming. Debt stands at <strong>${Math.round(p2.fiscal.debt)}% of GDP</strong>, the House is <strong>${p2.congress.houseMajority ? 'yours' : 'against you'}</strong>. How do you handle it?</p>
                    <div class="interview-answers">${choices}</div>
                </div>`);
        } else if (event.kind === 'opportunity') {
            const opp = window.PresidencySystem.OPPORTUNITIES.find(o => o.id === event.id);
            this.showModal(opp.title, `
                <div style="text-align:center;">
                    <p class="text-muted">${opp.text}</p>
                    <button class="btn btn-primary" onclick="GameUI.acknowledgePresidencyEvent()">TAKE THE WIN</button>
                </div>`);
        } else {
            this.showModal('🗓️ A Quiet Month', `
                <div style="text-align:center;">
                    <p class="text-muted">No major emergency this month. Routine governing continues.</p>
                    <button class="btn btn-primary" onclick="GameUI.acknowledgePresidencyEvent()">CONTINUE</button>
                </div>`);
        }
    },

    showSotu() {
        const PS = window.PresidencySystem;
        const p = window.GameEngine.state.presidency;
        const year = Math.floor((p.quarter - 1) / 4) + 1;
        const themes = PS.SOTU_THEMES.map(t =>
            `<button class="btn interview-answer" onclick="GameUI.pickSotuTheme('${t.id}')"><strong>${t.label}</strong> — ${t.desc}</button>`).join('');
        this.showModal('🎙️ THE STATE OF THE UNION', `
            <div class="crisis-stage">
                <p class="crisis-text">Year ${year}. The chamber is packed, the cameras are live, and the whole country is watching. What is the address about?</p>
                <div class="interview-answers">${themes}</div>
            </div>`);
    },

    pickSotuTheme(theme) {
        this._sotuTheme = theme;
        const PS = window.PresidencySystem;
        const tones = PS.SOTU_TONES.map(t =>
            `<button class="btn interview-answer" onclick="GameUI.deliverSotu('${t.id}')"><strong>${t.label}</strong> — ${t.desc}</button>`).join('');
        const label = PS.SOTU_THEMES.find(t => t.id === theme).label;
        this.showModal('🎙️ STRIKE THE TONE', `
            <div class="crisis-stage">
                <p class="crisis-text">Your address on <strong>${label}</strong>. How do you deliver it?</p>
                <div class="interview-answers">${tones}</div>
            </div>`);
    },

    deliverSotu(tone) {
        const presidency = window.PresidencySystem;
        const result = presidency.deliverSotu(this._sotuTheme, tone);
        if (!result) return;
        const p = window.GameEngine.state.presidency;
        window.Simulation.receipt(p, 'State of the Union',
            `${result.tier} · approval ${result.approvalDelta >= 0 ? '+' : ''}${result.approvalDelta}`);
        this.acknowledgePresidencyEvent();
    },

    resolveBudget(choiceIndex) {
        const result = window.PresidencySystem.resolveBudget(choiceIndex);
        if (!result) return;
        if (result.ok === false) {
            this.showToast(result.label,'warning');
            return;
        }
        this.closeModal();
        this.afterPresidencyEvent();
    },

    resolvePresidencyScandal(responseIndex) {
        if (!window.PresidencySystem.resolveScandal(responseIndex)) return;
        this.closeModal();
        this.afterPresidencyEvent();
    },

    showImpeachment() {
        const p = window.GameEngine.state.presidency;
        const hot = window.PresidencySystem._liveScandals().sort((a, b) => b.heat - a.heat)[0];
        this.showModal('⚖️ THE HOUSE IMPEACHES', `
            <div class="crisis-stage">
                <p class="crisis-text">The House has voted articles of impeachment over <strong>${hot ? hot.title : 'the scandals engulfing your presidency'}</strong>. It now goes to the Senate for trial — where <strong>67 votes</strong> convict and remove you from office. How do you fight it?</p>
                <div class="interview-answers">
                    <button class="btn interview-answer" onclick="GameUI.runImpeachment(true)">Mount a vigorous legal defense <span class="crisis-tag">PEELS BACK DEFECTORS</span></button>
                    <button class="btn interview-answer" onclick="GameUI.runImpeachment(false)">Stay above it and let the facts speak <span class="crisis-tag">PRESIDENTIAL — RISKIER</span></button>
                </div>
            </div>`);
    },

    runImpeachment(defend) {
        const res = window.PresidencySystem.resolveImpeachment(defend);
        if (!res) return;
        this.closeModal();
        this.showModal('⚖️ THE SENATE SITS AS A COURT', `
            <div class="senate-vote-stage">
                <div class="senate-vote-sub">ON THE CONVICTION OF THE PRESIDENT</div>
                <div class="senate-vote-name">67 VOTES TO CONVICT AND REMOVE</div>
                <div class="senate-tally"><span id="imp-guilty">0</span> GUILTY · <span id="imp-notguilty">0</span> NOT GUILTY</div>
                <div class="senate-vote-bar"><div class="senate-vote-fill" id="imp-fill" style="width:0%;background:#d42121;"></div><div class="senate-bar-mid" style="left:67%;"></div></div>
                <div class="senate-vote-result hidden" id="imp-result"></div>
                <div class="mt-2 hidden" id="imp-done" style="text-align:center;">
                    <button class="btn btn-primary" onclick="GameUI.finishImpeachment(${res.removed});">CONTINUE</button>
                </div>
            </div>`);
        let shown = 0;
        const timer = setInterval(() => {
            shown = Math.min(100, shown + 5);
            const g = Math.round(res.convict * shown / 100);
            const el = document.getElementById('imp-guilty');
            if (!el) { clearInterval(timer); return; }
            el.textContent = g;
            document.getElementById('imp-notguilty').textContent = Math.round(res.acquit * shown / 100);
            document.getElementById('imp-fill').style.width = g + '%';
            if (shown >= 100) {
                clearInterval(timer);
                const r = document.getElementById('imp-result');
                r.classList.remove('hidden');
                r.innerHTML = res.removed
                    ? `<span class="rejected">⚖️ CONVICTED ${res.convict}–${res.acquit} — REMOVED FROM OFFICE</span>`
                    : `<span class="confirmed">✅ ACQUITTED ${res.acquit}–${res.convict} — YOU SURVIVE</span>`;
                document.getElementById('imp-done').classList.remove('hidden');
            }
        }, 55);
    },

    finishImpeachment(removed) {
        this.closeModal();
        if (removed) { this.renderPresidency(); return; } // p.over → legacy report
        this.afterPresidencyEvent();
    },

    resolvePresidencyCrisis(choiceIndex) {
        if (!window.PresidencySystem.resolveCrisis(choiceIndex)) return;
        this.closeModal();
        this.afterPresidencyEvent();
    },

    appointPresidencyJustice(pickIndex) {
        if (!window.PresidencySystem.appointJustice(pickIndex)) return;
        this.closeModal();
        this.afterPresidencyEvent();
    },

    acknowledgePresidencyEvent() {
        window.PresidencySystem.acknowledgeEvent();
        this.closeModal();
        this.afterPresidencyEvent();
    },

    afterPresidencyEvent() {
        const p = window.GameEngine.state.presidency;
        if (p.pendingEvent) {
            this.endPresidencyQuarter();
            return;
        }
        this.renderPresidency();
        this.autoSave();
    },

    renderLegacyReport() {
        const gs = window.GameEngine.state;
        const p = gs.presidency;
        const L = p.legacy || window.PresidencySystem.computeLegacy();
        const partyClass = gs.playerCandidate.party === 'Democrat' ? 'dem' : 'rep';
        return `
            <div class="pres-shell">
                <div class="inauguration-panel ${partyClass}" style="margin-top:2rem;">
                    <div class="inaug-kicker">${window.Simulation.label(p).toUpperCase()} · THE HISTORIANS WEIGH IN</div>
                    <h2>THE ${gs.playerCandidate.name.split(' ').pop().toUpperCase()} PRESIDENCY</h2>
                    <div class="legacy-grade-row">
                        <div class="legacy-grade">${L.grade}</div>
                        <div class="legacy-title">${L.title}</div>
                    </div>
                    <div class="inaug-scorecard" style="flex-wrap:wrap;">
                        <div class="inaug-stat"><div class="retro-val">${L.laws}</div><div class="retro-label">Laws Signed</div></div>
                        <div class="inaug-stat"><div class="retro-val">${L.scotus}</div><div class="retro-label">Justices Seated</div></div>
                        <div class="inaug-stat"><div class="retro-val">${L.crisesWon}/${L.crisesWon + L.crisesLost}</div><div class="retro-label">Crises Handled</div></div>
                        ${L.wars ? `<div class="inaug-stat"><div class="retro-val">${L.warsWon}W · ${L.warsLost}L</div><div class="retro-label">Wars</div></div>` : ''}
                        <div class="inaug-stat"><div class="retro-val">${L.approval.toFixed(1)}%</div><div class="retro-label">Final Approval</div></div>
                        <div class="inaug-stat"><div class="retro-val">${L.population.toFixed(1)}M</div><div class="retro-label">Population</div></div>
                        <div class="inaug-stat"><div class="retro-val">${L.stability}</div><div class="retro-label">National Stability</div></div>
                    </div>
                    ${L.removed ? `<div class="legacy-signature unfinished">⚖️ CONVICTED AND REMOVED FROM OFFICE</div>` : L.impeached ? `<div class="legacy-signature">⚖️ IMPEACHED — ACQUITTED BY THE SENATE</div>` : ''}
                    ${L.scandals ? `<div class="legacy-signature ${L.scandals >= 3 ? 'unfinished' : ''}">🗞️ ${L.scandals} SCANDAL${L.scandals === 1 ? '' : 'S'} WEATHERED</div>` : ''}
                    ${p.fiscal ? `<div class="legacy-signature ${p.fiscal.debt <= 100 ? 'achieved' : p.fiscal.debt > 135 ? 'unfinished' : ''}">🏛️ NATIONAL DEBT LEFT AT ${Math.round(p.fiscal.debt)}% OF GDP</div>` : ''}
                    ${L.signatureName ? `<div class="legacy-signature ${L.signatureDone ? 'achieved' : 'unfinished'}">${L.signatureDone ? '🏆 ACHIEVED' : '✗ UNFINISHED'} — ${L.signatureName}</div>` : ''}
                    ${L.recovery ? `<div class="legacy-signature ${L.collapse ? 'unfinished' : 'achieved'}">CONTINUITY RECOVERY ${L.recovery}/100</div>` : ''}
                    <div class="iv-headline" style="margin:10px 0;">${L.outlook}</div>
                    ${p.term>=2 && p.month>=49 && !p.removedFromOffice && p.population>0 ? '<div class="legacy-signature achieved">🇺🇸 TWO TERMS SERVED — your place in history is settled</div>' : p.term>=2 ? '<div class="legacy-signature unfinished">SECOND TERM ENDED EARLY</div>' : ''}
                    ${this.renderCareerArchive()}
                    <div class="mt-2 btn-group" style="justify-content:center;">
                        ${this._canRunAgain(p, L) ? `<button class="btn btn-primary btn-lg" onclick="GameUI.runForReelection()">🇺🇸 RUN FOR RE-ELECTION (2032)</button>` : ''}
                        ${window.Simulation.canStartSecondTerm(gs)?'<button class="btn btn-primary" onclick="GameUI.startTransition()">BEGIN SECOND-TERM TRANSITION</button>':''}
                        <button class="btn ${this._canRunAgain(p, L) ? '' : 'btn-primary'} btn-lg" onclick="GameUI.startNewGame()">NEW CAMPAIGN</button>
                        <button class="btn btn-lg" onclick="GameUI.showScreen('title')">MAIN MENU</button>
                    </div>
                </div>
            </div>`;
    },

    // Eligible for re-election: not removed/apocalyptic, and not term-limited
    _canRunAgain(p, L) {
        return !L.removed && p.population>0 && p.month>=49 && (p.term || 1)<2 && !window.GameEngine.state.isIncumbentRun;
    },

    renderCareerArchive() {
        const career = window.GameEngine.state.career;
        const years = (career?.annualSnapshots || []).map(snapshot => snapshot.year).filter(Number.isInteger);
        const annual = years.length > 1 ? `Annual outcomes recorded from ${Math.min(...years)} to ${Math.max(...years)}.` :
            years.length ? `Annual outcomes recorded for ${years[0]}.` : '';
        return `<section class="career-archive" aria-labelledby="legacy-career-record">
            <div><h3 id="legacy-career-record">Career record</h3>${annual ? `<p class="text-muted">${annual}</p>` : ''}</div>
            <button type="button" class="btn btn-sm" onclick="GameUI.openCareerRecord()">Open career record</button>
        </section>`;
    },

    openCareerRecord(section='overview', filters={}) {
        this.showModal('Career record','<div id="career-record-view" class="career-record-view"></div>');
        const view = document.getElementById('career-record-view');
        window.CareerRecordView.mount(view,window.GameEngine.state,section,filters);
    },

    openCareerIssue(issueId) {
        this.openCareerRecord('issues',{issueId});
    },

    runForReelection() {
        const gs = window.GameEngine.state;
        const p = gs.presidency;
        if (!p || p.term !== 1 || p.month < 41 || p.removedFromOffice || p.population <= 0 || gs.isIncumbentRun) return;
        const L = p.legacy || window.PresidencySystem.computeLegacy();
        const seed = {
            term: p.term || 1,
            approval: p.approval,
            gdp: p.economy.gdp, inflation: p.economy.inflation,
            scandals: (p.scandals || []).length,
            warsWon: L.warsWon || 0, warsLost: L.warsLost || 0,
            signatureDone: !!L.signatureDone, signatureName: L.signatureName,
            debt: p.fiscal ? p.fiscal.debt : 100,
            deficit:p.fiscal?.deficit||0,
            playerName: gs.playerCandidate.name,
            career: window.CareerSystem ? window.CareerSystem.ensure(gs) : gs.career,
            countrySnapshot: window.CareerSystem ? (p.over?window.CareerSystem.closeTerm(p):window.CareerSystem.snapshotCountry(p)) : null,
        };
        try { localStorage.setItem('election2028_incumbent', JSON.stringify(seed)); } catch (e) {}

        const incumbent = gs.playerCandidate;
        const party = gs.playerParty;
        const oppPool = party === 'democrat' ? window.CandidateData.republicans : window.CandidateData.democrats;
        const opponent = oppPool[Math.floor(window.GameEngine.random() * oppPool.length)];
        const vp = gs.vpChoice || null;
        window.GameEngine.startReelection(incumbent, opponent, gs.difficulty || 'realistic', seed, vp);

        // Restore UI candidate references and drop into the war room
        this.playerParty = party;
        this.selectedDemocrat = party === 'democrat' ? incumbent : opponent;
        this.selectedRepublican = party === 'republican' ? incumbent : opponent;
        this.showScreen('game');
        this.renderGameScreen();
        this.autoSave();
        this.showModal('🇺🇸 THE 2032 CAMPAIGN', `
            <div style="text-align:center;">
                <div class="iv-tier">RUNNING AS THE INCUMBENT</div>
                <p class="text-muted">You skip the primary and face ${opponent.name} in the general election. Your record is your platform: ${seed.approval}% approval, ${seed.gdp.toFixed(1)}% growth${seed.signatureDone ? `, and ${seed.signatureName} delivered` : ''}${seed.warsLost ? `, but ${seed.warsLost} war${seed.warsLost === 1 ? '' : 's'} lost` : ''}${seed.scandals ? `, and ${seed.scandals} scandal${seed.scandals === 1 ? '' : 's'} to answer for` : ''}. Win, and you serve your second and final term.</p>
                ${this.renderAccountabilityDocket(window.GameEngine.state.accountability.docket)}
                <button class="btn btn-primary" onclick="GameUI.closeModal();">TO THE WAR ROOM</button>
            </div>`);
    },

    renderAccountabilityDocket(docket, showEvidenceLinks=false) {
        if (!docket) return '';
        const link = issue => showEvidenceLinks && issue.id ? `<button type="button" class="btn btn-sm" data-issue-id="${this.escapeHtml(issue.id)}" aria-label="View evidence for ${this.escapeHtml(issue.title)}" onclick="GameUI.openCareerIssue(this.dataset.issueId)">View evidence</button>` : '';
        const liabilities = (docket.liabilities || []).map(x => `<div class="accountability-item liability"><span>ANSWER FOR</span><strong>${this.escapeHtml(x.title)}</strong>${x.fact ? `<small>${this.escapeHtml(x.fact)}</small>` : ''}${link(x)}</div>`).join('');
        const achievements = (docket.achievements || []).map(x => `<div class="accountability-item achievement"><span>RUN ON</span><strong>${this.escapeHtml(x.title)}</strong>${link(x)}</div>`).join('');
        return `<div class="accountability-docket"><div class="en-retro-title">THE ACCOUNTABILITY DOCKET</div>${liabilities}${achievements}<p><strong>Referendum:</strong> ${this.escapeHtml(docket.referendum)}</p></div>`;
    },

    // ═══════════════════════════════════════════════
    // WAR POWERS
    // ═══════════════════════════════════════════════
    renderWarBanner(p) {
        if (!p.war || p.war.resolved) return '';
        const w = p.war;
        const momClass = w.momentum >= 60 ? 'winning' : w.momentum <= 40 ? 'losing' : 'even';
        const ally = w.withUs.map(n => `<span class="war-flag" title="${n.name}">${n.flag}</span>`).join('') || '<span class="war-none">— you fight alone —</span>';
        const enemy = w.against.map(n => `<span class="war-flag" title="${n.name}">${n.flag}</span>`).join('') || '<span class="war-none">— no allies —</span>';
        return `
            <div class="war-banner">
                <div class="war-banner-head">
                    <span class="war-live">⚔️ AT WAR</span>
                    <span class="war-vs">UNITED STATES vs ${w.adversary.flag} ${w.adversary.name.toUpperCase()} ${w.adversary.nuclear ? '<span class="war-nuke">☢ NUCLEAR</span>' : ''}</span>
                    <span class="war-round">QUARTER ${w.round} · ${w.casualties}k CASUALTIES</span>
                </div>
                <div class="war-momentum-wrap">
                    <span class="war-side-label enemy">${w.adversary.flag} ${w.enemyStrength}</span>
                    <div class="war-momentum">
                        <div class="war-momentum-fill ${momClass}" style="width:${w.momentum}%"></div>
                        <div class="war-momentum-mid"></div>
                        <div class="war-momentum-text">${w.momentum >= 55 ? 'YOU ARE WINNING' : w.momentum <= 45 ? 'YOU ARE LOSING' : 'THE FRONT IS FROZEN'}</div>
                    </div>
                    <span class="war-side-label us">🇺🇸 ${w.ourStrength}</span>
                </div>
                <div class="war-coalitions">
                    <div class="war-coalition"><span class="war-col-label us">WITH YOU</span> ${ally}</div>
                    <div class="war-coalition"><span class="war-col-label enemy">AGAINST YOU</span> ${enemy}</div>
                </div>
            </div>`;
    },

    renderWarActions(p, acted) {
        const w = p.war;
        const nuke = w.adversary.nuclear;
        return `
            <div class="panel-section-title">${acted ? 'ORDERS ARE GIVEN' : 'YOUR WAR ORDERS THIS MONTH'}</div>
            <button class="btn action-btn war-order" ${acted ? 'disabled' : ''} onclick="GameUI.doWarPosture('escalate')">
                <span class="action-icon">💥</span>
                <span class="action-copy"><span class="action-label">Escalate — Surge</span><span class="action-desc">Throw everything forward. Best chance to swing the front — highest casualties${nuke ? ', and against a nuclear foe, real risk of the unthinkable' : ''}.</span></span>
            </button>
            <button class="btn action-btn war-order" ${acted ? 'disabled' : ''} onclick="GameUI.doWarPosture('hold')">
                <span class="action-icon">🛡️</span>
                <span class="action-copy"><span class="action-label">Hold the Line</span><span class="action-desc">Consolidate and let your material advantage grind. Steady, lower cost.</span></span>
            </button>
            <button class="btn action-btn war-order" ${acted ? 'disabled' : ''} onclick="GameUI.doWarPosture('negotiate')">
                <span class="action-icon">🕊️</span>
                <span class="action-copy"><span class="action-label">Sue for Peace</span><span class="action-desc">End it now. The deal you get depends entirely on who's winning today.</span></span>
            </button>
            <button class="btn action-btn war-order" ${acted ? 'disabled' : ''} onclick="GameUI.doWarPosture('withdraw')">
                <span class="action-icon">↩️</span>
                <span class="action-copy"><span class="action-label">Order Withdrawal</span><span class="action-desc">End the mission without another round. Approval and legacy fall, but future costs stop.</span></span>
            </button>`;
    },

    showWarRoom() {
        const p = window.GameEngine.state.presidency;
        if (p.acted || window.PresidencySystem.atWar()) return;
        const standing = (p.diplomaticStanding || 55) + window.WarSystem._cabinetDiplomacy();
        const cards = window.WarSystem.ADVERSARIES.map(a => {
            const preview = window.WarSystem.formCoalition(a, p.diplomaticStanding || 55, window.WarSystem._cabinetDiplomacy(), true);
            const allyFlags = preview.withUs.map(n => n.flag).join('') || '—';
            const enemyFlags = [...(a.bloc || []).map(id => (window.WarSystem.WORLD.find(w => w.id === id) || {}).flag || '').filter(Boolean), ...preview.against.map(n => n.flag)];
            const enemyStr = [...new Set(enemyFlags)].join('') || '—';
            const sizeClass = a.strength <= 25 ? 'safe' : a.strength <= 45 ? 'mid' : a.strength <= 75 ? 'hard' : 'extreme';
            return `
                <div class="war-target">
                    <div class="war-target-head">
                        <span class="war-target-flag">${a.flag}</span>
                        <div>
                            <div class="war-target-name">${a.name} <span class="war-size ${sizeClass}">${a.size}</span> ${a.nuclear ? '<span class="war-nuke">☢</span>' : ''}</div>
                            <div class="war-target-pop">Population ${a.population} · Military strength ${a.strength}/100</div>
                        </div>
                    </div>
                    <div class="war-target-scenario">${a.scenario}</div>
                    <div class="war-target-preview">
                        <span class="war-prev us">Likely with you: ${allyFlags}</span>
                        <span class="war-prev enemy">Likely against: ${enemyStr}</span>
                    </div>
                    <button class="btn btn-sm war-declare-confirm" onclick="GameUI.showWarAuthorization('${a.id}')">CONSIDER WAR WITH ${a.name.toUpperCase()}</button>
                </div>`;
        }).join('');
        this.showModal('⚔️ THE WAR ROOM', `
            <p class="text-muted" style="margin-bottom:10px;">Your diplomatic standing is <strong>${Math.round(standing)}/100</strong> — it decides how many allies rally to you. A small aggressor is winnable; a nuclear superpower has ended presidencies. Choose carefully.</p>
            <div class="war-target-list">${cards}</div>`);
    },

    showWarAuthorization(adversaryId) {
        const adversary = window.WarSystem.getAdversary(adversaryId);
        const p = window.GameEngine.state.presidency;
        if (!adversary || !p) return;
        this.showModal('WAR AUTHORIZATION & MISSION', `
            <div class="crisis-stage">
                <p class="crisis-text">Before forces move against ${adversary.name}, put the case on the record. The authorization, objective, projected duration, casualties, and cost will return in any reelection campaign.</p>
                <div class="interview-answers">
                    <button class="btn interview-answer" ${p.capital < 1 ? 'disabled' : ''} onclick="GameUI.declareWar('${adversaryId}','CONGRESSIONAL AUTHORIZATION')">Seek congressional authorization <span class="crisis-tag">1 CAPITAL · APPROVAL +1</span></button>
                    <button class="btn interview-answer" onclick="GameUI.declareWar('${adversaryId}','ALLIED TREATY AUTHORITY')">Invoke allied treaty authority <span class="crisis-tag">NO IMMEDIATE APPROVAL CHANGE</span></button>
                    <button class="btn interview-answer" onclick="GameUI.declareWar('${adversaryId}','ARTICLE II EMERGENCY AUTHORITY')">Act under Article II emergency authority <span class="crisis-tag">APPROVAL −2</span></button>
                </div>
            </div>`);
    },

    declareWar(adversaryId, authorization) {
        if (!window.PresidencySystem.act('declarewar', { adversaryId, authorization })) return;
        this.closeModal();
        const w = window.GameEngine.state.presidency.war;
        this.showModal('⚔️ THE UNITED STATES IS AT WAR', `
            <div style="text-align:center;">
                <div class="iv-tier">${w.adversary.flag} vs 🇺🇸</div>
                <p class="text-muted">War is declared on ${w.adversary.name}. The coalitions have formed. Your generals await orders — advance the month to begin the fight.</p>
                <div class="war-declare-summary">
                    <div>🇺🇸 Your bloc strength: <strong>${w.ourStrength}</strong> (${w.withUs.length} ${w.withUs.length === 1 ? 'ally' : 'allies'})</div>
                    <div>${w.adversary.flag} Enemy bloc strength: <strong>${w.enemyStrength}</strong> (${w.against.length} against you)</div>
                    <div>Opening momentum: <strong>${w.momentum}/100</strong></div>
                    <div>Authorization: <strong>${w.authorization}</strong></div>
                    <div>Objective: <strong>${w.objective}</strong></div>
                    <div>Projected duration/cost: <strong>${w.projectedDuration} · ${w.projectedCost} debt points</strong></div>
                </div>
                <button class="btn btn-primary" onclick="GameUI.closeModal(); GameUI.renderPresidency();">TO THE SITUATION ROOM</button>
            </div>`);
    },

    doWarPosture(posture) {
        window.PresidencySystem.act('warposture', { posture });
        this.renderPresidency();
    },

    // Called from endPresidencyQuarter when the pending event is a war battle
    showWarBattle(result) {
        const p = window.GameEngine.state.presidency;
        const w = p.war;
        if (result && result.nuclear) {
            this.showModal('☢️ NUCLEAR EXCHANGE', `
                <div style="text-align:center;">
                    <div class="iv-tier bad">THE UNTHINKABLE</div>
                    ${this.renderExchangeMap()}
                    <p class="text-muted">Escalation crossed the last line. ${result.killed} million Americans were killed. ${result.continues?'Survivors now depend on emergency governance and reconstruction.':'No population survives.'}</p>
                    <button class="btn btn-primary" onclick="GameUI.closeModal(); GameUI.finishWarThenAdvance();">ENTER THE AFTERMATH</button>
                </div>`);
            return;
        }
        if (w.resolved) { this.showWarOutcome(w); return; }
        const swing = result && result.swing;
        const dir = swing >= 0 ? 'gains ground' : 'gives ground';
        this.showModal(`⚔️ MONTH ${w.round} — THE FRONT`, `
            <div style="text-align:center;">
                <div class="war-battle-mom ${w.momentum >= 55 ? 'great' : w.momentum <= 45 ? 'bad' : ''}">MOMENTUM ${w.momentum}/100</div>
                <p class="text-muted">Under a <strong>${w.posture}</strong> posture, the front ${dir}. ${w.casualties}k total casualties. ${w.momentum >= 75 ? 'Victory is within reach.' : w.momentum <= 25 ? 'The war is slipping away.' : 'The fighting grinds on.'}</p>
                <button class="btn btn-primary" onclick="GameUI.closeModal(); GameUI.finishWarThenAdvance();">CONTINUE</button>
            </div>`);
    },

    showWarOutcome(w) {
        const good = w.outcome === 'victory' || w.outcome === 'peace';
        const cls = w.outcome === 'victory' ? 'great' : w.outcome === 'defeat' || w.outcome === 'nuclear' ? 'bad' : '';
        const blurb = {
            victory: `Total victory over ${w.adversary.name}. The nation is triumphant and history will remember who led it.`,
            peace: `A negotiated peace with ${w.adversary.name} — not a parade, but an honorable end on your terms.`,
            quagmire: `The war with ${w.adversary.name} ends in a bloody stalemate. Nobody won, and the country knows it.`,
            defeat: `Defeat. ${w.adversary.name} has beaten the United States. The cost — in lives, in standing, in your presidency — is severe.`,
        }[w.outcome] || '';
        this.showModal(`⚔️ THE WAR IS OVER`, `
            <div style="text-align:center;">
                <div class="iv-tier ${cls}">${w.resultLabel}</div>
                <p class="text-muted">${blurb}</p>
                <div class="war-declare-summary">
                    <div>Approval ${w.resultApproval >= 0 ? '+' : ''}${w.resultApproval}</div>
                    <div>${w.round} months of war · ${w.casualties}k casualties</div>
                </div>
                <button class="btn btn-primary" onclick="GameUI.closeModal(); GameUI.finishWarThenAdvance();">CONTINUE</button>
            </div>`);
    },

    finishWarThenAdvance() {
        window.PresidencySystem.resolveWarEvent();
        this.afterPresidencyEvent();
    },

    // ═══════════════════════════════════════════════
    // TV INTERVIEW SET-PIECE
    // ═══════════════════════════════════════════════
    showInterviewVenues() {
        if (!window.InterviewSystem.isAvailable()) return;
        const venues = window.InterviewSystem.getVenues(window.GameEngine.state.playerParty);
        const cards = venues.map(v => `
            <div class="interview-venue" onclick="GameUI.startInterview('${v.id}')">
                <div class="iv-icon">${v.icon}</div>
                <div class="iv-main">
                    <div class="iv-network">${v.network} <span class="iv-vibe ${v.id}">${v.vibe}</span></div>
                    <div class="iv-anchor">with ${v.anchor}</div>
                    <div class="iv-desc">${v.desc}</div>
                </div>
            </div>`).join('');
        this.showModal('📺 Book the Sit-Down', `
            <p class="text-muted" style="margin-bottom:12px;">Where you sit determines who's watching — and how sharp the knives are.</p>
            <div class="interview-venue-list">${cards}</div>`);
    },

    startInterview(venueId) {
        const { venue } = window.InterviewSystem.start(venueId);
        if(!venue) return;
        this._interviewQ = 0;
        this._interviewVenue = venue;
        this.renderInterviewQuestion();
        this.autoSave();
    },

    renderInterviewQuestion() {
        const gs = window.GameEngine.state;
        const ctx = gs.interviews.active;
        const venue = this._interviewVenue;
        const qi = this._interviewQ;
        const q = ctx.questions[qi];
        const cand = gs.playerCandidate;
        const opts = q.options.map((o, i) =>
            `<button class="btn interview-answer" onclick="GameUI.answerInterview(${qi}, ${i})">${o.text}</button>`).join('');
        this.showModal(`${venue.icon} ${venue.network} — LIVE`, `
            <div class="interview-stage">
                <div class="interview-topbar">
                    <span class="iv-bug">${venue.network.toUpperCase()} <span class="live-dot-inline"></span>LIVE</span>
                    <span class="iv-qcount">QUESTION ${qi + 1} / ${ctx.questions.length}</span>
                </div>
                <div class="interview-anchor-line">
                    <span class="speaker-chip moderator-chip">🎙️ ${venue.anchor.toUpperCase()}</span>
                    <div class="interview-question">${q.q}</div>
                </div>
                <div class="interview-you">
                    ${window.Portraits.html(cand, 'portrait-chip')} <strong>Your answer:</strong>
                </div>
                <div class="interview-answers">${opts}</div>
                <div id="interview-reaction" class="interview-reaction"></div>
            </div>`);
    },

    answerInterview(qIndex, optIndex) {
        const res = window.InterviewSystem.answer(qIndex, optIndex);
        if (!res) return;
        this.autoSave();
        // Show the reaction beat, then advance
        document.querySelectorAll('.interview-answer').forEach(b => b.disabled = true);
        const box = document.getElementById('interview-reaction');
        if (box) {
            box.innerHTML = `
                <div class="iv-score ${res.crit === 'disaster' ? 'bad' : res.crit === 'viral' ? 'great' : res.score >= 60 ? 'good' : ''}">
                    ${res.crit === 'viral' ? '🔥 ' : res.crit === 'disaster' ? '💀 ' : ''}${res.reaction}
                </div>
                <div style="text-align:center;margin-top:10px;">
                    <button class="btn btn-primary btn-sm" onclick="GameUI.nextInterviewBeat()">${qIndex + 1 < 3 ? 'NEXT QUESTION →' : 'WRAP THE INTERVIEW →'}</button>
                </div>`;
        }
    },

    nextInterviewBeat() {
        const gs = window.GameEngine.state;
        this._interviewQ++;
        if (this._interviewQ < gs.interviews.active.questions.length) {
            this.renderInterviewQuestion();
        } else {
            this.finishInterview();
        }
    },

    finishInterview() {
        const summary = window.InterviewSystem.finish();
        if (!summary) return;
        const tierClass = summary.tier === 'MASTERCLASS' ? 'great' : summary.tier === 'SOLID' ? 'good' : summary.tier === 'ROUGH' ? '' : 'bad';
        this.showModal('📺 The Verdict', `
            <div class="interview-verdict">
                <div class="iv-tier ${tierClass}">${summary.tier}</div>
                <div class="iv-headline">"${summary.headline}"</div>
                ${summary.hadViral ? '<div class="iv-clip great">🔥 A clip from this one is going viral — for the right reasons.</div>' : ''}
                ${summary.hadDisaster ? '<div class="iv-clip bad">💀 The stumble is everywhere. The clip has more views than the interview.</div>' : ''}
                <ul class="iv-effects">${summary.effects.map(e => `<li>${e}</li>`).join('')}</ul>
                <div style="text-align:center;margin-top:12px;">
                    <button class="btn btn-primary" onclick="GameUI.closeModal(); GameUI.renderActionPanel(); GameUI.updateTopBar();">BACK TO THE TRAIL</button>
                </div>
            </div>`);
    },

    // ═══════════════════════════════════════════════
    // TRANSITION & CABINET
    // ═══════════════════════════════════════════════
    startTransition() {
        const gs = window.GameEngine.state;
        const result = gs.electionResult || this._lastResults;
        if (result?.winner !== 'player') return;
        let priorCabinet;
        if (gs.isIncumbentRun && gs.presidency) {
            if (!gs.presidency.over) {
                this.openGoverning();
                this.showToast('The current term continues until January 20.', 'info');
                return;
            }
            if (!window.Simulation.canStartSecondTerm(gs)) {
                this.showToast('This career has ended.', 'info');
                return;
            }
            const snapshot = window.CareerSystem.snapshotCountry(gs.presidency);
            priorCabinet = window.Simulation.retainedCabinet(snapshot);
            gs.presidency = null;
            gs.transition = null;
        }
        this.showScreen('election-night');
        const transition = window.GameEngine.beginTransition(result);
        if (priorCabinet) {
            transition.posts = priorCabinet;
            transition.retainedPostIds = Object.keys(priorCabinet);
            window.GameEngine.checkTransitionComplete();
        }
        this.renderTransition();
    },

    renderTransition() {
        const gs = window.GameEngine.state;
        const t = gs.transition;
        if (!t) return;
        this.autoSave();
        const host = document.getElementById('election-night-content');
        if (!host) return;
        const partyClass = gs.playerCandidate.party === 'Democrat' ? 'dem' : 'rep';
        const seatPct = t.senateSeats;
        const filled = window.CabinetData.POSTS.filter(p => t.posts[p.id]).length;
        const retainedIds = t.retainedPostIds || [];

        const cardFor = (post) => {
            const pick = t.posts[post.id];
            if (pick) {
                const retained = retainedIds.includes(post.id);
                const vote = retained ? '<span class="cab-vote appointed">RETAINED FROM FIRST TERM</span>' :
                    pick.votesFor !== null && pick.votesFor !== undefined
                    ? `<span class="cab-vote">CONFIRMED ${pick.votesFor}–${pick.votesAgainst}</span>`
                    : `<span class="cab-vote appointed">APPOINTED</span>`;
                return `
                    <div class="cabinet-card filled ${partyClass}">
                        <div class="cab-icon">${post.icon}</div>
                        <div class="cab-post">${post.title}</div>
                        <div class="cab-portrait">${window.Portraits.html({ ...pick, portraitEmoji: post.icon })}</div>
                        <div class="cab-name">${pick.name}</div>
                        <div class="cab-pick-title">${pick.title || ''}</div>
                        ${vote}
                        ${retained ? `<button class="btn btn-sm" onclick="GameUI.reviewCabinetReplacement('${post.id}')">Consider replacement</button>` : ''}
                    </div>`;
            }
            return `
                <div class="cabinet-card open" role="button" tabindex="0" aria-label="Choose ${post.title}" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" onclick="GameUI.showCabinetPicker('${post.id}')">
                    <div class="cab-icon">${post.icon}</div>
                    <div class="cab-post">${post.title}</div>
                    <div class="cab-empty">MAKE YOUR PICK</div>
                    <div class="cab-desc">${post.desc}</div>
                    ${post.confirmable ? '<div class="cab-tag">SENATE CONFIRMATION REQUIRED</div>' : '<div class="cab-tag safe">NO CONFIRMATION NEEDED</div>'}
                </div>`;
        };
        const postCards = window.CabinetData.GROUPS.map(g => {
            const posts = window.CabinetData.POSTS.filter(p => p.group === g.id);
            if (!posts.length) return '';
            return `<div class="cab-group-title">${g.title}</div>
                    <div class="cabinet-grid">${posts.map(cardFor).join('')}</div>`;
        }).join('');

        const finale = t.complete ? this.renderInauguration() : '';
        const logLines = t.log.slice(-4).reverse().map(l => `<div class="transition-log-line">${l}</div>`).join('');

        host.innerHTML = `
            <div class="transition-shell">
                <div class="transition-header">
                    <div class="transition-kicker">THE TRANSITION · 73 DAYS TO INAUGURATION</div>
                    <h2>PRESIDENT-ELECT ${gs.playerCandidate.name.toUpperCase()}</h2>
                    <div class="transition-meta">
                        <div class="senate-bar-wrap">
                            <div class="senate-bar-label">YOUR SENATE: <strong>${t.senateSeats}</strong> SEATS</div>
                            <div class="senate-bar">
                                <div class="senate-bar-fill ${partyClass}" style="width:${seatPct}%"></div>
                                <div class="senate-bar-mid"></div>
                            </div>
                        </div>
                        <div class="capital-wrap" title="Political capital — spend it to cut deals in tough confirmations">
                            POLITICAL CAPITAL <strong>${'⭐'.repeat(Math.min(t.capital, 12)) || '—'}</strong> (${t.capital})
                        </div>
                        <div class="cab-progress">${filled}/${window.CabinetData.POSTS.length} SEATS FILLED</div>
                    </div>
                    ${retainedIds.length ? '<p class="retained-cabinet-label">Serving officials can continue into your second term. Review replacements below, or begin your presidency with the lineup shown.</p>' : ''}
                </div>
                ${finale}
                ${postCards}
                ${logLines ? `<div class="transition-log">${logLines}</div>` : ''}
            </div>`;
        host.scrollTop = 0;
    },

    reviewCabinetReplacement(postId) {
        const transition = window.GameEngine.state.transition;
        if (!transition?.retainedPostIds?.includes(postId) || !transition.posts[postId]) return;
        transition.replacementBackups ||= {};
        transition.replacementBackups[postId] = transition.posts[postId];
        delete transition.posts[postId];
        transition.retainedPostIds = transition.retainedPostIds.filter(id => id !== postId);
        transition.complete = false;
        this.renderTransition();
        this.showCabinetPicker(postId);
    },

    restoreCabinetMember(postId) {
        const transition = window.GameEngine.state.transition;
        const previous = transition?.replacementBackups?.[postId];
        if (!previous || transition.posts[postId]) return;
        const person = window.People.key(previous);
        if (Object.values(transition.posts).some(member=>window.People.key(member) === person)) {
            this.showToast('This official has already accepted another post.', 'warning');
            return;
        }
        transition.posts[postId] = previous;
        transition.retainedPostIds.push(postId);
        delete transition.replacementBackups[postId];
        window.GameEngine.checkTransitionComplete();
        this.closeModal();
        this.renderTransition();
    },

    showCabinetPicker(postId) {
        const post = window.CabinetData.POSTS.find(p => p.id === postId);
        const options = window.GameEngine.getCabinetOptions(postId);
        const t = window.GameEngine.state.transition;
        this._pickerPost = postId;
        const controversyTag = (c) => {
            if (!post.confirmable) return '';
            const [label, cls] = c >= 70 ? ['EXTREME FIGHT', 'extreme'] : c >= 50 ? ['HARD FIGHT', 'hard'] : c >= 30 ? ['SOME FRICTION', 'mid'] : ['SMOOTH SAILING', 'safe'];
            return `<span class="cab-controversy ${cls}">${label}</span>`;
        };
        const cards = options.map((o, i) => `
            <div class="cabinet-option" id="cab-opt-${i}">
                ${o.rival ? '<div class="wildcard-badge">TEAM OF RIVALS</div>' : ''}
                <div class="cab-opt-portrait">${window.Portraits.html({ ...o, portraitEmoji: post.icon })}</div>
                <div class="cab-opt-main">
                    <div class="cab-opt-name">${o.name} ${controversyTag(o.controversy)}</div>
                    <div class="cab-opt-title">${o.title}${o.age ? ` · Age ${o.age}` : ''}${o.home ? ` · ${o.home}` : ''}</div>
                    <div class="cab-opt-blurb">${o.bio || o.blurb || ''}</div>
                    ${(o.concerns && o.concerns.length) ? `<div class="cab-concerns">${o.concerns.map(c => `<div class="cab-concern">⚠ ${c}</div>`).join('')}</div>` : ''}
                    ${this.createStatBar('Competence', o.competence, 'dem')}
                    ${this.createStatBar('Loyalty', o.loyalty, 'rep')}
                </div>
                <div class="cab-opt-actions">
                    <button class="btn btn-sm btn-primary" onclick="GameUI.confirmNomination('${postId}', ${i})">${o.acting ? 'INSTALL ACTING OFFICIAL' : post.confirmable ? 'NOMINATE' : 'APPOINT'}</button>
                </div>
            </div>`).join('');
        this._pickerOptions = options;
        this.showModal(`${post.icon} ${post.title}`, `
            <p class="text-muted" style="margin-bottom:12px;">${post.desc} ${post.confirmable ? `Your Senate holds <strong>${t.senateSeats}</strong> seats — 50 votes confirms (your VP breaks a tie).${options.some(o => o.acting) ? ' The regular bench is exhausted, so a career official may now serve in an acting capacity.' : ''}` : ''}</p>
            ${t.replacementBackups?.[postId] ? `<button class="btn" onclick="GameUI.restoreCabinetMember('${postId}')">Keep the preceding official</button>` : ''}
            <div class="cabinet-option-list">${cards}</div>`);
    },

    confirmNomination(postId, optionIndex) {
        const option = (this._pickerOptions || [])[optionIndex];
        if (!option) return;
        const post = window.CabinetData.POSTS.find(p => p.id === postId);
        if (!post.confirmable || option.acting) {
            const result = window.GameEngine.nominate(postId, option, 'floor');
            if (!result) return;
            this.closeModal();
            this.showToast(option.acting ? `${option.name} installed in an acting capacity` : `${option.name} appointed ${post.title}`, 'success');
            this.renderTransition();
            return;
        }
        // Hearing strategy: how do you play the two weeks before the vote?
        const t = window.GameEngine.state.transition;
        this.showModal(`🎯 Hearing Strategy — ${option.name}`, `
            <p class="text-muted" style="margin-bottom:12px;">${option.name} for ${post.title}. Controversy: <strong>${option.controversy}</strong> · Your Senate: <strong>${t.senateSeats}</strong> · Capital: <strong>${t.capital}⭐</strong></p>
            <div class="interview-answers">
                <button class="btn interview-answer" onclick="GameUI.runNomination('${postId}', ${optionIndex}, 'floor')">
                    Straight to the floor — no prep, no promises, spend nothing
                    <span class="crisis-tag">FREE · RAW ODDS</span></button>
                <button class="btn interview-answer" ${t.capital >= 1 ? '' : 'disabled'} onclick="GameUI.runNomination('${postId}', ${optionIndex}, 'murder')">
                    Murder boards — two weeks of brutal mock hearings blunt the attacks
                    <span class="crisis-tag">−1⭐ · CONTROVERSY −14</span></button>
                <button class="btn interview-answer" ${t.capital >= 2 ? '' : 'disabled'} onclick="GameUI.runNomination('${postId}', ${optionIndex}, 'deals')">
                    Cut deals — trade projects and judgeships for wavering votes
                    <span class="crisis-tag">−2⭐ · WHIP 2 DEFECTORS, BUY 1 CROSSOVER</span></button>
            </div>`);
    },

    runNomination(postId, optionIndex, strategy) {
        const option = (this._pickerOptions || [])[optionIndex];
        if (!option) return;
        const post = window.CabinetData.POSTS.find(p => p.id === postId);
        const result = window.GameEngine.nominate(postId, option, strategy);
        if (!result) return;
        this.closeModal();
        // Animated Senate roll call
        const target = result.votesFor;
        this.showModal('🏛️ THE SENATE VOTES', `
            <div class="senate-vote-stage">
                <div class="senate-vote-sub">ON THE NOMINATION OF</div>
                <div class="senate-vote-name">${option.name.toUpperCase()} — ${post.title.toUpperCase()}</div>
                <div class="senate-tally"><span id="senate-yea">0</span> YEA · <span id="senate-nay">0</span> NAY</div>
                <div class="senate-vote-bar"><div class="senate-vote-fill" id="senate-vote-fill" style="width:0%"></div><div class="senate-bar-mid"></div></div>
                <div class="senate-vote-result hidden" id="senate-vote-result"></div>
                <div class="mt-2 hidden" id="senate-vote-done" style="text-align:center;">
                    <button class="btn btn-primary" onclick="GameUI.closeModal(); GameUI.renderTransition();">CONTINUE</button>
                </div>
            </div>`);
        let shown = 0;
        const timer = setInterval(() => {
            shown = Math.min(100, shown + 5);
            const yea = Math.round(target * shown / 100);
            const nay = Math.round((100 - target) * shown / 100);
            const yeaEl = document.getElementById('senate-yea');
            if (!yeaEl) { clearInterval(timer); return; }
            yeaEl.textContent = yea;
            document.getElementById('senate-nay').textContent = nay;
            document.getElementById('senate-vote-fill').style.width = (yea) + '%';
            if (shown >= 100) {
                clearInterval(timer);
                const res = document.getElementById('senate-vote-result');
                res.classList.remove('hidden');
                const detail = `<div class="senate-vote-detail">${result.defections} defection${result.defections === 1 ? '' : 's'} from your side · ${result.crossovers} crossover${result.crossovers === 1 ? '' : 's'} won${result.strategy !== 'floor' ? ` · ${result.strategy === 'murder' ? 'murder boards paid off' : 'deals were cut'}` : ''}</div>`;
                res.innerHTML = (result.confirmed
                    ? `<span class="confirmed">✅ CONFIRMED ${result.votesFor}–${result.votesAgainst}</span>`
                    : `<span class="rejected">❌ REJECTED ${result.votesFor}–${result.votesAgainst} — the nomination collapses</span>`) + detail;
                document.getElementById('senate-vote-done').classList.remove('hidden');
            }
        }, 60);
    },

    renderInauguration() {
        const gs = window.GameEngine.state;
        const t = gs.transition;
        const grade = window.GameEngine.getCabinetGrade();
        const partyClass = gs.playerCandidate.party === 'Democrat' ? 'dem' : 'rep';
        const seats = window.CabinetData.POSTS.map(post => {
            const pick = t.posts[post.id];
            return `<div class="inaug-member">
                <div class="inaug-portrait">${window.Portraits.html({ ...pick, portraitEmoji: post.icon })}</div>
                <div class="inaug-name">${pick.name}</div>
                <div class="inaug-post">${post.title}</div>
            </div>`;
        }).join('');
        return `
            <div class="inauguration-panel ${partyClass}">
                <div class="inaug-kicker">JANUARY 20, ${gs.isIncumbentRun?2033:2029} · THE WEST FRONT OF THE CAPITOL</div>
                <h2>🇺🇸 INAUGURATION DAY</h2>
                <p class="inaug-oath">"I do solemnly swear that I will faithfully execute the Office of President of the United States..."</p>
                <div class="inaug-grid">${seats}</div>
                <div class="inaug-scorecard">
                    <div class="inaug-stat"><div class="retro-val">${grade ? grade.letter : '—'}</div><div class="retro-label">Cabinet Grade</div></div>
                    <div class="inaug-stat"><div class="retro-val">${t.senateSeats}</div><div class="retro-label">Senate Seats</div></div>
                    <div class="inaug-stat"><div class="retro-val">${t.capital}⭐</div><div class="retro-label">Capital Remaining</div></div>
                </div>
                <div class="mt-2 btn-group" style="justify-content:center;">
                    <button class="btn btn-primary btn-lg" onclick="GameUI.startPresidency()">🦅 BEGIN YOUR PRESIDENCY →</button>
                    <button class="btn btn-lg" onclick="GameUI.startNewGame()">PLAY AGAIN</button>
                    <button class="btn btn-lg" onclick="GameUI.showScreen('title')">MAIN MENU</button>
                </div>
            </div>`;
    },

    // ═══════════════════════════════════════════════
    // BREAKING NEWS TICKER
    // ═══════════════════════════════════════════════
    updateTicker(headlines) {
        const ticker = document.getElementById('ticker-content');
        if (!ticker) return;
        const allHeadlines = [...headlines, ...window.EventSystem.BreakingNewsTicker.headlines.slice(0, 2)];
        ticker.innerHTML = window.EventSystem.BreakingNewsTicker.getTickerHTML(allHeadlines);
    },

    // ═══════════════════════════════════════════════
    // TOASTS
    // ═══════════════════════════════════════════════
    showToast(message, type) {
        const container = document.getElementById('toast-container');
        // Keep the stack short so notifications never pile up over the UI
        while (container.children.length >= 3) container.firstChild.remove();
        const toast = document.createElement('div');
        toast.className = `toast toast-${type || 'info'}`;
        toast.textContent = message;
        const dismiss = () => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(16px)';
            toast.style.transition = 'all 0.3s ease';
            setTimeout(() => toast.remove(), 300);
        };
        toast.onclick = dismiss;          // tap to clear immediately
        container.appendChild(toast);
        setTimeout(dismiss, 4000);
    },

    // ═══════════════════════════════════════════════
    // HOW TO PLAY / CREDITS
    // ═══════════════════════════════════════════════
    showHowToPlay() {
        this.showModal('How To Play', `
            <div style="font-size:0.9rem;line-height:1.7;color:var(--text-secondary);">
                <h4 style="color:var(--text-primary);margin-bottom:8px;">Welcome to Election 2028</h4>
                <p>Win the nomination, win the White House, and govern through a two-term career. Match modern, historical, or custom candidates against the AI.</p>
                <h4 style="color:var(--text-primary);margin:16px 0 8px;">Core Loop</h4>
                <ul style="padding-left:20px;">
                    <li><strong>Visit states</strong> to boost your polling in key battlegrounds</li>
                    <li><strong>Plan three weekly actions</strong> — travel, events, organizing, or preparation. Your candidate also has one unique move per campaign.</li>
                    <li><strong>Run ads</strong> — TV or digital in exact $50K steps. Ads use money, not action slots. Larger buys help, with diminishing returns and finite weekly market inventory.</li>
                    <li><strong>Hold events</strong> — rallies fire up the base, town halls win persuadables</li>
                    <li><strong>Raise money</strong> — you need cash for everything</li>
                    <li><strong>Build coalitions</strong> — labor, youth, suburban, and more</li>
                    <li><strong>Respond to events</strong> — scandals, crises, and media firestorms</li>
                    <li><strong>Win debates</strong> — viral moments can shift the entire race</li>
                </ul>
                <h4 style="color:var(--text-primary);margin:16px 0 8px;">Winning</h4>
                <p>Win <strong>270 electoral votes</strong> on Election Night. Published polls are noisy estimates, not counted votes. A 269–269 race goes to the simulated House delegations, with the Senate choosing the vice president separately.</p>
                <h4 style="color:var(--text-primary);margin:16px 0 8px;">Governing and reelection</h4>
                <p>Each term lasts 48 months. Make one optional major move or maintain course. Fast-forward stops for required business. Your 24-week reelection campaign starts in month 41 while budgets, wars, and implementation continue. Winning in November does not skip the serving term: the transition begins January 20.</p>
                <p>Debt, deficits, wars, scandals, and unfinished promises become your reelection record. Every incumbent debate includes two record questions. Concrete pledges carry deadlines, and initiatives count as delivered only when their outcome conditions are met.</p>
                <h4 style="color:var(--text-primary);margin:16px 0 8px;">Continuity</h4>
                <p>Normal games keep automatic checkpoints and a backup; Iron mode keeps one continuity checkpoint with no rollback. An update waits for Save &amp; Reload. Once fully downloaded, maps, portraits, fonts, and play work offline. Nuclear devastation starts aftermath governance while population survives; elections and removal can also end your presidency.</p>
                <h4 style="color:var(--text-primary);margin:16px 0 8px;">Tips</h4>
                <ul style="padding-left:20px;">
                    <li>Money matters — don't go broke</li>
                    <li>Scandal vulnerability can spiral — stay disciplined</li>
                    <li>The opponent is AI-controlled and will fight back</li>
                    <li>Momentum is king in the final weeks</li>
                    <li>Going negative hurts your opponent but makes you vulnerable</li>
                </ul>
            </div>`);
    },

    showCredits() {
        this.showModal('Credits', `
            <div style="text-align:center;color:var(--text-secondary);">
                <h3 style="color:var(--text-primary);">Election 2028 · 2.3</h3>
                <p>A Political Strategy Game</p>
                <p style="margin-top:16px;font-size:0.85rem;">All candidate information based on publicly documented reporting as of March 2026.</p>
                <p style="font-size:0.85rem;">Scandals and controversies are labeled as opposition attack lines, reported criticisms, or campaign liabilities.</p>
                <p style="margin-top:16px;font-size:0.8rem;color:var(--text-muted);">This is a work of political fiction and strategy gaming.<br>No endorsement of any candidate or party is intended.</p>
                <p style="font-size:0.8rem;color:var(--text-muted);">Modern and historical portraits are original AI-generated editorial illustrations based on public visual references, not photographs or endorsements. Geography: public-domain Natural Earth. Typography: Space Grotesk and IBM Plex Mono, SIL Open Font License. Strategic scores and future events are fictional game mechanics.</p>
            </div>`);
    },

    showCandidateDossier(candidateId) {
        const allCandidates = [...window.CandidateData.democrats, ...window.CandidateData.republicans,
            ...(window.LegendData?.democrats || []), ...(window.LegendData?.republicans || []), ...(window.CandidateData.custom || [])];
        const found = allCandidates.find(x => x.id === candidateId);
        if (!found) return;
        const c = window.CandidateData.completeProfile(found);
        const barClass = c.party === 'Democrat' ? 'dem' : 'rep';
        this.showModal(`${c.name} — Dossier`, `
            <div style="font-size:0.9rem;">
                <div style="text-align:center;margin-bottom:16px;">
                    <div class="candidate-portrait dossier-portrait">${window.Portraits.html(c)}</div>
                    <div style="font-weight:700;font-size:1.2rem;">${c.name}</div>
                    <div class="text-muted">${c.title} | Age ${c.age} | ${c.homeState}</div>
                    <div style="font-style:italic;margin-top:4px;">"${c.slogan}"</div>
                </div>
                <p style="margin-bottom:12px;color:var(--text-secondary);">${c.bio}</p>
                <h4 style="margin-bottom:8px;">Stats</h4>
                ${this.createStatBar('Charisma', c.charisma, barClass)}
                ${this.createStatBar('Debate', c.debate, barClass)}
                ${this.createStatBar('Fundraising', c.fundraising, barClass)}
                ${this.createStatBar('Discipline', c.discipline, barClass)}
                ${this.createStatBar('Media', c.mediaHandling, barClass)}
                ${this.createStatBar('Base Energy', c.baseEnthusiasm, barClass)}
                ${this.createStatBar('Crossover', c.crossoverAppeal, barClass)}
                ${this.createStatBar('Scandal Armor', c.scandalResistance, barClass)}
                <h4 style="margin:12px 0 8px;">Strengths</h4>
                <ul style="padding-left:20px;color:var(--accent-green);font-size:0.85rem;">${(c.strengths || []).map(s => `<li>${s}</li>`).join('')}</ul>
                <h4 style="margin:12px 0 8px;">Vulnerabilities</h4>
                <ul style="padding-left:20px;color:var(--accent-red);font-size:0.85rem;">${(c.vulnerabilities || []).map(v => `<li>${v}</li>`).join('')}</ul>
            </div>`);
    },

    // ═══════════════════════════════════════════════
    // UTILITY
    // ═══════════════════════════════════════════════
    formatMoney(amount) {
        const n = Number(amount);
        if (n >= 1000000000) return (n / 1000000000).toFixed(1) + 'B';
        if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
        if (n >= 1000) return (n / 1000).toFixed(0) + 'K';
        return n.toString();
    },

    formatPercent(value) {
        return Math.round(value * 10) / 10 + '%';
    },
};
