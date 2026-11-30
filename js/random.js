/**
 * Election 2028 — deterministic random number generator.
 * The seed and cursor live in the serialized game state, so reloading a save
 * never silently changes the outcome stream.
 */
window.GameRandom = {
    presentationStreams: new WeakMap(),

    createSeed() {
        const now = Date.now() >>> 0;
        const entropy = (typeof crypto !== 'undefined' && crypto.getRandomValues)
            ? crypto.getRandomValues(new Uint32Array(1))[0]
            : Math.floor(Math.random() * 0xffffffff);
        return (now ^ entropy) >>> 0 || 0x6d2b79f5;
    },

    next(state) {
        if (!state) return Math.random();
        state.seed = (state.seed >>> 0) || 0x6d2b79f5;
        state.cursor = (state.cursor || 0) + 1;
        let t = state.seed += 0x6d2b79f5;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },

    derive(seed, context) {
        let value = (seed >>> 0) ^ 0x811c9dc5;
        for (const character of context) value = Math.imul(value ^ character.codePointAt(0), 0x01000193);
        return { seed: value >>> 0 || 1, cursor: 0 };
    },

    stream(game, name) {
        if (name === 'simulation') return game.rng;
        const seed = game.initialSeed ?? game.rng.seed;
        if (name === 'presentation') {
            if (!this.presentationStreams.has(game)) this.presentationStreams.set(game, this.derive(seed, name));
            return this.presentationStreams.get(game);
        }
        game.randomStreams ??= {};
        return game.randomStreams[name] ??= this.derive(seed, name);
    },

    int(state, min, max) {
        return Math.floor(this.next(state) * (max - min + 1)) + min;
    },

    pick(state, items) {
        return items && items.length ? items[Math.floor(this.next(state) * items.length)] : null;
    },
};
