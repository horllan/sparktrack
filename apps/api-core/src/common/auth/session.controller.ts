import { Controller, Get, HttpCode, Inject, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Kysely } from 'kysely';
import type { SparkTrackDatabase } from '@sparktrack/db';
import { KYSELY } from '../database/database.module';
import { AllowUnprovisionedLearner } from './auth.guard';
import { AllowEndedSession, SessionKeepalive, pgSessionStore, type SessionClaims, type SessionInfo } from './sessions';

function describe(info: SessionInfo | undefined, now = Date.now()) {
  if (!info) return { ok: true };
  return {
    ok: true,
    idleSeconds: Math.max(0, Math.floor((info.idleEndsAt - now) / 1000)),
    expiresInSeconds: Math.max(0, Math.floor((info.expiresAt - now) / 1000)),
  };
}

/** Session state for the web app's timeout warning, keepalive ("Stay signed in") and sign-out. */
@ApiTags('auth')
@ApiBearerAuth()
@Controller('v1/auth/session')
export class SessionController {
  constructor(@Inject(KYSELY) private readonly db: Kysely<SparkTrackDatabase>) {}

  @Get()
  @AllowUnprovisionedLearner()
  @ApiOperation({ summary: 'Seconds left before the idle and absolute session limits' })
  state(@Req() req: { session?: SessionInfo }) {
    return describe(req.session);
  }

  @Post('keepalive')
  @HttpCode(200)
  @SessionKeepalive()
  @AllowUnprovisionedLearner()
  @ApiOperation({ summary: '"Stay signed in": counts as activity (never extends the absolute limit)' })
  keepalive(@Req() req: { session?: SessionInfo }) {
    return describe(req.session);
  }

  @Post('logout')
  @HttpCode(200)
  @AllowEndedSession()
  @AllowUnprovisionedLearner()
  @ApiOperation({ summary: 'Ends this sign-in on the server (works even after it expired)' })
  async logout(@Req() req: { sessionClaims?: SessionClaims }) {
    const c = req.sessionClaims;
    if (c?.sessionId) {
      const store = pgSessionStore(this.db);
      const row = await store.get(c.sessionId).catch(() => null);
      if (row && row.user_id === c.userId) await store.revoke(c.sessionId, 'sign_out', new Date());
    }
    return { ok: true };
  }
}
