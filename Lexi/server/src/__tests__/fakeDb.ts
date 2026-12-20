/** A small in-memory stand-in for MongoDB, enough for the services that take their database from outside. */
const get = (doc: any, path: string) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), doc);

const set = (doc: any, path: string, value: unknown) => {
    const keys = path.split('.');
    let target = doc;
    for (const key of keys.slice(0, -1)) {
        if (target[key] == null || typeof target[key] !== 'object') target[key] = {};
        target = target[key];
    }
    target[keys[keys.length - 1]] = value;
};

const isCondition = (cond: any) =>
    cond !== null &&
    typeof cond === 'object' &&
    !(cond instanceof Date) &&
    Object.keys(cond).some((k) => k.startsWith('$'));

export const matches = (doc: any, filter: any): boolean =>
    Object.entries(filter || {}).every(([key, cond]: [string, any]) => {
        const value = get(doc, key);
        if (isCondition(cond)) {
            if ('$exists' in cond && (value !== undefined) !== cond.$exists) return false;
            if ('$ne' in cond && value === cond.$ne) return false;
            if ('$gte' in cond && !(value >= cond.$gte)) return false;
            return true;
        }
        if (cond === null) return value == null;
        return value instanceof Date || cond instanceof Date ? +value === +cond : String(value) === String(cond);
    });

/** A copy that keeps dates as dates (the real database does the same on insert). */
const copy = (value: any): any => {
    if (value instanceof Date) return new Date(value.getTime());
    if (Array.isArray(value)) return value.map(copy);
    if (value && typeof value === 'object') {
        const out: any = {};
        for (const [k, v] of Object.entries(value)) out[k] = copy(v);
        return out;
    }
    return value;
};

export const collection = (docs: any[] = []) => ({
    docs,
    findOne: async (filter: any) => docs.find((d) => matches(d, filter)) || null,
    countDocuments: async (filter: any) => docs.filter((d) => matches(d, filter)).length,
    find: (filter: any) => {
        const found = () => docs.filter((d) => matches(d, filter));
        return {
            toArray: async () => found(),
            limit: (n: number) => ({ toArray: async () => found().slice(0, n) }),
        };
    },
    insertOne: async (doc: any) => void docs.push(doc),
    deleteMany: async (filter: any) => {
        for (let i = docs.length - 1; i >= 0; i--) if (matches(docs[i], filter)) docs.splice(i, 1);
    },
    updateOne: async (filter: any, update: any, options: any = {}) => {
        let doc = docs.find((d) => matches(d, filter));
        if (!doc) {
            if (!options.upsert) return { matchedCount: 0, modifiedCount: 0 };
            doc = copy(update.$setOnInsert || {});
            docs.push(doc);
        }
        for (const [path, value] of Object.entries(update.$set || {})) set(doc, path, value);
        return { matchedCount: 1, modifiedCount: 1 };
    },
});

export const makeDb = (names: string[], seed: Record<string, any[]> = {}) => {
    const cols: Record<string, ReturnType<typeof collection>> = {};
    for (const name of names) cols[name] = collection(seed[name] || []);
    return { db: { collection: (name: string) => cols[name] }, cols };
};
