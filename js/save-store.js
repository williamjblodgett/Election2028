/** Validate every checkpoint before use and keep one recoverable previous revision. */
window.SaveStore = {
    key: 'election2028_save',
    backup: 'election2028_save_backup',
    active: null,

    version(value) {
        return value.saveVersion ?? 1;
    },

    validate(value) {
        const object = item => item && typeof item === 'object' && !Array.isArray(item);
        const integerIn = (item, min, max) => Number.isInteger(item) && item >= min && item <= max;
        const finite = Number.isFinite;
        const text = item => typeof item === 'string' && item.trim().length > 0;
        const candidate = item => object(item) && text(item.id) && text(item.name) && ['Democrat', 'Republican'].includes(item.party);
        if (!object(value) || !integerIn(this.version(value), 1, window.GameEngine.SAVE_VERSION) ||
            !integerIn(value.week, 1, 100) || !candidate(value.playerCandidate) || !candidate(value.opponentCandidate) ||
            !object(value.campaign) || !object(value.opponent) || !object(value.finances) ||
            !finite(value.finances.cashOnHand) || value.finances.cashOnHand < 0 ||
            !object(value.statePolling) || !window.StateData.every(({ id }) => {
                const poll = value.statePolling[id];
                return object(poll) && finite(poll.player) && finite(poll.opponent);
            })) {
            throw new Error('This checkpoint is incomplete, damaged, or from a newer version.');
        }
        const transition = value.transition;
        if (transition && (!object(transition.posts) || !finite(transition.senateSeats) || !finite(transition.capital))) {
            throw new Error('The saved cabinet transition is incomplete.');
        }
        const p = value.presidency;
        if (p && (!object(p) || !object(p.congress) || !finite(p.congress.senateSeats) ||
            !object(p.economy) || ![p.economy.gdp, p.economy.inflation, p.economy.unemployment].every(finite) ||
            !object(p.fiscal) || !finite(p.fiscal.debt) || !finite(p.approval) ||
            ![p.enacted, p.eos, p.scandals, p.crisisLog, p.log].every(Array.isArray) ||
            (p.population !== undefined && (!finite(p.population) || p.population < 0)) ||
            (p.month !== undefined && !integerIn(p.month, 1, 49)) ||
            (p.month === undefined && !integerIn(p.quarter, 1, 17)))) {
            throw new Error('The saved presidency is incomplete.');
        }
        const debate = value.flow?.debate;
        if (value.flow?.screen === 'debate' && (!object(debate) || !Array.isArray(debate.questions) ||
            !integerIn(debate.idx, 0, debate.questions.length) || !object(debate.playerScores) || !object(debate.opponentScores))) {
            throw new Error('The saved debate is incomplete.');
        }
        const checkpoint = value.checkpoint;
        if (checkpoint && (!object(checkpoint) || !text(checkpoint.careerId) || !integerIn(checkpoint.revision, 1, Number.MAX_SAFE_INTEGER))) {
            throw new Error('The saved revision is invalid.');
        }
        return value;
    },

    inspect(storage) {
        try {
            storage ??= window.localStorage;
            const raw = storage.getItem(this.key);
            const archived = storage.getItem(this.backup);
            let reason;
            for (const [entry, recovered] of [[raw, false], [archived, true]]) {
                if (!entry) continue;
                try {
                    return { ok: true, value: this.validate(JSON.parse(entry)), raw, archived, recovered };
                } catch (error) {
                    reason ??= error.message;
                }
            }
            return { ok: false, raw, reason: reason || 'No saved career found.' };
        } catch {
            return { ok: false, unavailable: true, reason: 'Browser storage is unavailable.' };
        }
    },

    careerId() {
        return globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${window.GameRandom.createSeed().toString(36)}`;
    },

    beginCareer(state) {
        try {
            const expected = window.localStorage.getItem(this.key);
            this.active = { careerId: this.careerId(), revision: 0, expected };
            delete state.checkpoint;
        } catch {
            this.active = null;
        }
    },

    migrate(value) {
        const gs = this.validate(value);
        for (const [candidateKey, ticketKey] of [['playerCandidate', 'playerTicket'], ['opponentCandidate', 'opponentTicket']]) {
            if (gs[candidateKey].isCustom) {
                const profile = window.CandidateData.customProfile(gs[candidateKey]);
                if (!profile) throw new Error('The saved custom candidate profile is invalid.');
                gs[candidateKey] = profile;
                if (gs[ticketKey]) gs[ticketKey].nominee = profile;
            }
        }
        if (gs.presidency) {
            gs.presidency.month ??= Math.max(1, Math.min(49, (gs.presidency.calendar?.monthsElapsed ?? (gs.presidency.quarter - 1) * 3) + 1));
        } else if (gs.isIncumbentRun && !gs.concurrentCampaign) {
            gs.legacyElectionInterlude = true;
        }
        gs.flow ??= { screen: gs.presidency ? 'presidency' : gs.transition ? 'cabinet' : gs.electionResult ? 'election-night' : 'game' };
        gs.finances.ledger ??= [];
        gs.commandState ??= { week: gs.week, used: 0, visits: [], keys: [], receipts: {} };
        gs.saveVersion = window.GameEngine.SAVE_VERSION;
        return this.validate(gs);
    },

    flowSnapshot(state) {
        const ui = window.GameUI;
        if (!ui || ['title', 'select'].includes(ui.currentScreen)) return state.flow;
        const flow = {
            screen: state.transition && !state.transition.complete ? 'cabinet' : ui.currentScreen,
            weeklyEvents: ui.weeklyEvents || [],
            pendingEventChoices: ui.pendingEventChoices || {},
            pendingWeek: ui._pendingWeek || null
        };
        if (flow.screen === 'presidency' && state.presidency && !state.presidency.over && !state.presidency.signature) {
            flow.decision = 'choose_signature';
        }
        if (flow.screen === 'debate' && ui.debateCtx) {
            const { advanceTimer, ...debate } = ui.debateCtx;
            flow.debate = debate;
        }
        return flow;
    },

    save(manual = false) {
        const state = window.GameEngine.state;
        if (!state?.playerCandidate) return { ok: false, reason: 'No campaign to save.' };
        if (manual && state.difficulty === 'iron') return { ok: false, reason: 'Iron mode keeps an automatic continuity checkpoint only.' };
        try {
            const storage = window.localStorage;
            if (!storage) return { ok: false, reason: 'Browser storage is unavailable.' };
            const old = storage.getItem(this.key);
            if (!this.active && !old) this.beginCareer(state);
            const active = this.active;
            if (!active || old !== active.expected || (state.checkpoint && state.checkpoint.careerId !== active.careerId)) {
                return { ok: false, stale: true, reason: 'Another tab changed the saved career. Reopen the game to load the latest checkpoint.' };
            }

            let previous;
            if (old) {
                try { previous = JSON.parse(old); } catch { /* Keep the last valid backup. */ }
            }
            if (previous && this.version(previous) > window.GameEngine.SAVE_VERSION) {
                return { ok: false, reason: 'A newer game version created the saved career.' };
            }
            const flow = this.flowSnapshot(state);
            const snapshot = { ...state, saveVersion: window.GameEngine.SAVE_VERSION, flow };
            if (state.checkpoint && JSON.stringify(snapshot) === old) return { ok: true };
            const checkpoint = { careerId: active.careerId, revision: active.revision + 1 };
            snapshot.checkpoint = checkpoint;
            const data = JSON.stringify(snapshot);
            this.validate(JSON.parse(data));
            if (previous && state.difficulty !== 'iron') {
                try { this.validate(previous); } catch { previous = null; }
                if (previous) storage.setItem(this.backup, old);
            }
            storage.setItem(this.key, data);
            state.checkpoint = checkpoint;
            state.flow = flow;
            state.saveVersion = snapshot.saveVersion;
            this.active = { ...checkpoint, expected: data };
            if (state.difficulty === 'iron') storage.removeItem(this.backup);
            return { ok: true };
        } catch (error) {
            return { ok: false, reason: `Save failed: ${error.message}` };
        }
    },

    load(storage) {
        const source = this.inspect(storage);
        if (!source.ok) return source;
        const engine = window.GameEngine;
        const previous = engine.state;
        const entries = [[JSON.stringify(source.value), source.recovered]];
        if (!source.recovered && source.archived) entries.push([source.archived, true]);
        let reason;
        for (const [raw, recovered] of entries) {
            try {
                this.validate(JSON.parse(raw));
                const state = this.migrate(engine.deserialize(raw));
                engine.reconcilePrimaryTicket();
                this.active = {
                    careerId: state.checkpoint?.careerId || this.careerId(),
                    revision: state.checkpoint?.revision || 0,
                    expected: source.raw
                };
                return { ok: true, state, recovered };
            } catch (error) {
                engine.state = previous;
                reason ??= error.message;
            }
        }
        return { ok: false, reason };
    }
};
