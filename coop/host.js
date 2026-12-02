import { createCoopSimulation } from './simulation.js';
import { createCoopTransport } from './transport.js';

const host = '127.0.0.1';
const port = Number(process.env.ZORKA_COOP_PORT || 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid ZORKA_COOP_PORT');

const origins = new Set(['http://localhost:5173', 'http://127.0.0.1:5173',
    'http://localhost:4173', 'http://127.0.0.1:4173']);
for (const origin of (process.env.ZORKA_COOP_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean)) {
    const url = new URL(origin);
    if (url.protocol !== 'https:' || url.origin !== origin) throw new Error('Expected an exact HTTPS origin');
    origins.add(origin);
}

const session = createCoopTransport({ host, port, origins, simulation: createCoopSimulation() });
session.server.once('listening', () => {
    console.log(`Listening at ws://${host}:${port}`);
    console.log(`Room code: ${session.roomCode}`);
    console.log(`Private host claim: ${session.hostClaim}`);
    console.log('Open Join Co-op, enter the room code and your private host claim, then share only the room code.');
});
session.server.once('error', async error => {
    console.error(error.message);
    process.exitCode = 1;
    await session.close();
});
process.once('SIGINT', () => session.close());
process.once('SIGTERM', () => session.close());
