import { createNexoraApp } from './src/app.js';
import { releaseExpiredReservations } from './src/services/commerce.js';

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
    try {
        const app = await createNexoraApp();

        const sweepTimer = setInterval(() => {
            releaseExpiredReservations().catch((err) => {
                console.error('[ReservationSweep] error:', err.message);
            });
        }, 60_000);
        sweepTimer.unref();

        app.listen(PORT, '0.0.0.0', () => {
            console.log(`NEXORA server running at http://0.0.0.0:${PORT}`);
        });
    } catch (err) {
        console.error('Failed to start NEXORA server:', err.message);
        process.exit(1);
    }
}

startServer();
