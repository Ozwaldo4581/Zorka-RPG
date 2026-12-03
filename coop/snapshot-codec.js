const RECORD_LISTS = ['players', 'projectiles', 'asteroids', 'hazards', 'vfx', 'references', 'events'];
const INTERNED_FIELDS = new Set(['roomId', 'color', 'entityType']);

export function packAdventureSnapshot(world) {
    const packed = { ...world };
    const stringIds = new Map();
    const valueFor = (key, value) => {
        if (!INTERNED_FIELDS.has(key) || typeof value !== 'string') return value;
        if (!stringIds.has(value)) stringIds.set(value, stringIds.size);
        return stringIds.get(value);
    };
    for (const key of RECORD_LISTS) {
        const records = world[key];
        if (!records?.length) continue;
        // Share common keys across the whole list. Keep sparse fields in the
        // optional final object so omitted values stay omitted after decoding.
        const columns = Object.keys(records[0]).filter(field => records.every(record => record[field] !== undefined));
        const common = new Set(columns);
        const rows = records.map(record => {
            const row = columns.map(field => valueFor(field, record[field]));
            const extra = Object.entries(record).filter(([field, value]) => !common.has(field) && value !== undefined);
            if (extra.length) row.push(Object.fromEntries(extra.map(([field, value]) => [field, valueFor(field, value)])));
            return row;
        });
        packed[key] = { columns, rows };
    }
    packed.strings = [...stringIds.keys()];
    return packed;
}

export function unpackAdventureSnapshot(packed) {
    const { strings, ...world } = packed;
    const valueFor = (key, value) => INTERNED_FIELDS.has(key) && Number.isInteger(value) ? strings[value] : value;
    for (const key of RECORD_LISTS) {
        const list = packed[key];
        if (!list || Array.isArray(list)) continue;
        const { columns, rows } = list;
        world[key] = rows.map(row => {
            const record = {};
            for (let i = 0; i < columns.length; i++) record[columns[i]] = valueFor(columns[i], row[i]);
            for (const [field, value] of Object.entries(row[columns.length] || {})) record[field] = valueFor(field, value);
            return record;
        });
    }
    return world;
}
