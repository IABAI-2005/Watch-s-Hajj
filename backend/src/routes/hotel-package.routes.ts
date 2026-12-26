import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.ts';
import type { HotelPackageService } from '../services/hotel-package.service.ts';

export function registerHotelPackageRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  hotelPackageService: HotelPackageService
): void {
  app.post('/api/v1/hotels/:hotelId/packages', async (request) => {
    const user = ctx.requireAuth(request);
    const { hotelId } = request.params as { hotelId: string };
    const pkg = hotelPackageService.buildPackage(hotelId, user, ctx.clockService.nowMs());
    return { package: pkg };
  });

  app.get('/api/v1/hotels/:hotelId/packages/latest', async (request) => {
    const user = ctx.requireAuth(request);
    const { hotelId } = request.params as { hotelId: string };
    const pkg = hotelPackageService.getLatestForHotel(hotelId, user, ctx.clockService.nowMs());
    return { package: pkg };
  });

  app.get('/api/v1/pilgrim/package', async (request) => {
    const session = ctx.requireWatchSession(request);
    const pkg = hotelPackageService.getLatestForWatch(session.watchId);
    return { package: pkg };
  });
}
