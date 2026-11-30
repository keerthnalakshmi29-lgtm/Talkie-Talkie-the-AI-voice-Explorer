import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import crypto from 'node:crypto';
import { createServer as createViteServer } from 'vite';
import { loadDb, saveDb, recordAggregateError } from './server/store.ts';
import {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  requireAuth,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  getMapsApiKey,
  searchRealPlaces,
  getRealPlaceDetails,
  computeRealRoute,
  geocodeManualArea,
  reverseGeocodeCoords,
  MapsApiError,
} from './server/mapsService.ts';
import {
  converseWithTalkie,
  transcribeAudioWithGemini,
  synthesizeFemaleVoiceWithGemini,
} from './server/geminiService.ts';
import type { TravelModeOption } from './src/types.ts';

const PORT = 3000;

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Ensure DB initializes cleanly
  loadDb();

  // --- Auth Routes ---
  app.post('/api/auth/register', (req, res) => {
    const { fullName, email, city, password } = (req.body || {}) as {
      fullName?: string;
      email?: string;
      city?: string;
      password?: string;
    };

    const cleanName = typeof fullName === 'string' ? fullName.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanCity = typeof city === 'string' ? city.trim() : '';
    const cleanPass = typeof password === 'string' ? password : '';

    if (cleanName.length < 2 || cleanName.length > 80) {
      res.status(400).json({ error: 'Please enter your full name (2–80 characters).' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (cleanCity.length < 2 || cleanCity.length > 80) {
      res.status(400).json({ error: 'Please enter your home city.' });
      return;
    }
    if (cleanPass.length < 6 || cleanPass.length > 128) {
      res.status(400).json({ error: 'Please choose a password of at least 6 characters.' });
      return;
    }

    const db = loadDb();
    if (db.users.some((u) => u.email === cleanEmail)) {
      res.status(409).json({
        error: 'An account with that email already exists. Please log in instead.',
      });
      return;
    }

    const { hash, salt } = hashPassword(cleanPass);
    const now = new Date().toISOString();
    const newUser = {
      id: crypto.randomUUID(),
      fullName: cleanName,
      email: cleanEmail,
      city: cleanCity,
      passwordHash: hash,
      salt,
      role: 'user' as const,
      createdAt: now,
      lastActiveAt: now,
    };

    db.users.push(newUser);
    saveDb(db);

    const token = signToken({
      sub: newUser.id,
      role: newUser.role,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
    });

    res.status(201).json({
      token,
      user: {
        id: newUser.id,
        fullName: newUser.fullName,
        email: newUser.email,
        city: newUser.city,
        role: newUser.role,
        createdAt: newUser.createdAt,
      },
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = (req.body || {}) as {
      email?: string;
      password?: string;
    };
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPass = typeof password === 'string' ? password : '';

    if (!cleanEmail || !cleanPass) {
      res.status(400).json({ error: 'Please enter both your email address and password.' });
      return;
    }

    const db = loadDb();
    const user = db.users.find((u) => u.email === cleanEmail);
    if (!user || !verifyPassword(cleanPass, user.passwordHash, user.salt)) {
      res.status(401).json({ error: 'Invalid email address or password.' });
      return;
    }

    user.lastActiveAt = new Date().toISOString();
    saveDb(db);

    const token = signToken({
      sub: user.id,
      role: user.role,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
    });

    res.json({
      token,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        city: user.city,
        role: user.role,
        createdAt: user.createdAt,
      },
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const u = req.authUser!;
    saveDb(loadDb());
    res.json({
      user: {
        id: u.id,
        fullName: u.fullName,
        email: u.email,
        city: u.city,
        role: u.role,
        createdAt: u.createdAt,
      },
    });
  });

  // --- Maps Config & Location Helpers ---
  app.get('/api/maps/config', (_req, res) => {
    const apiKey = getMapsApiKey();
    res.json({
      apiKey,
      configured: Boolean(apiKey),
    });
  });

  app.post('/api/maps/geocode', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { query } = (req.body || {}) as { query?: string };
    const cleanQuery = typeof query === 'string' ? query.trim() : '';
    if (!cleanQuery || cleanQuery.length > 160) {
      res.status(400).json({ error: 'Please enter a valid city or neighborhood name.' });
      return;
    }
    try {
      const result = await geocodeManualArea(cleanQuery);
      res.json(result);
    } catch (err) {
      const msg =
        err instanceof MapsApiError ? err.message : 'Unable to resolve that location.';
      recordAggregateError('geocode', msg);
      if (err instanceof MapsApiError) {
        res.status(err.status).json({ error: err.message, quotaExceeded: err.quotaExceeded });
        return;
      }
      res.status(500).json({ error: 'Unable to resolve that location right now.' });
    }
  });

  app.post('/api/maps/reverse-geocode', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { lat, lng } = (req.body || {}) as { lat?: number; lng?: number };
    if (typeof lat !== 'number' || typeof lng !== 'number') {
      res.status(400).json({ error: 'Valid latitude and longitude are required.' });
      return;
    }
    const areaLabel = await reverseGeocodeCoords(lat, lng);
    res.json({ areaLabel });
  });

  app.post('/api/maps/route', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { originLat, originLng, destLat, destLng, travelMode } = (req.body || {}) as {
      originLat?: number;
      originLng?: number;
      destLat?: number;
      destLng?: number;
      travelMode?: TravelModeOption;
    };

    if (
      typeof originLat !== 'number' ||
      typeof originLng !== 'number' ||
      typeof destLat !== 'number' ||
      typeof destLng !== 'number'
    ) {
      res.status(400).json({ error: 'Origin and destination coordinates are required.' });
      return;
    }

    const mode: TravelModeOption =
      travelMode === 'DRIVE' || travelMode === 'TRANSIT' || travelMode === 'WALK'
        ? travelMode
        : 'WALK';

    try {
      const route = await computeRealRoute({
        originLat,
        originLng,
        destLat,
        destLng,
        travelMode: mode,
      });
      const db = loadDb();
      db.featureUsage.mapRoutesViewed += 1;
      saveDb(db);
      res.json({ route });
    } catch (err) {
      const msg =
        err instanceof MapsApiError ? err.message : 'Unable to calculate route.';
      recordAggregateError('routes', msg);
      if (err instanceof MapsApiError) {
        res.status(err.status).json({ error: err.message, quotaExceeded: err.quotaExceeded });
        return;
      }
      res.status(500).json({ error: 'Unable to calculate route right now.' });
    }
  });

  // --- Places Routes ---
  app.post('/api/places/search', requireAuth, async (req: AuthenticatedRequest, res) => {
    const {
      query,
      categoryLabel,
      lat,
      lng,
      areaLabel,
      radiusMeters,
      includedType,
      inputMode,
      skipLog,
    } = (req.body || {}) as {
      query?: string;
      categoryLabel?: string;
      lat?: number;
      lng?: number;
      areaLabel?: string;
      radiusMeters?: number;
      includedType?: string;
      inputMode?: 'voice' | 'text';
      skipLog?: boolean;
    };

    if (typeof lat !== 'number' || typeof lng !== 'number') {
      res.status(400).json({ error: 'Location coordinates are required for nearby discovery.' });
      return;
    }

    try {
      const places = await searchRealPlaces({
        query,
        lat,
        lng,
        radiusMeters: radiusMeters || 5000,
        includedType,
        maxResultCount: 10,
      });

      if (!skipLog) {
        const db = loadDb();
        db.featureUsage.placeDiscovery += 1;
        db.searchLogs.push({
          id: crypto.randomUUID(),
          userId: req.authUser!.id,
          category: (categoryLabel || includedType || 'Nearby').trim(),
          city: (areaLabel || req.authUser!.city || 'Unknown').split(',')[0].trim(),
          inputMode: inputMode === 'voice' ? 'voice' : 'text',
          resultCount: places.length,
          createdAt: new Date().toISOString(),
        });
        saveDb(db);
      }

      res.json({ places });
    } catch (err) {
      const msg =
        err instanceof MapsApiError ? err.message : 'Failed to search nearby places.';
      recordAggregateError('places_search', msg);
      if (err instanceof MapsApiError) {
        res.status(err.status).json({ error: err.message, quotaExceeded: err.quotaExceeded });
        return;
      }
      res.status(500).json({ error: 'Failed to search nearby places.' });
    }
  });

  // Photo proxy (avoids exposing API key in browser <img> tags)
  app.get('/api/places/photo', async (req, res) => {
    const rawName = typeof req.query.name === 'string' ? req.query.name.trim() : '';
    const maxWidthPx = Math.min(Math.max(Number(req.query.maxWidthPx) || 800, 100), 1600);

    if (!/^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/.test(rawName)) {
      res.status(400).json({ error: 'Invalid photo resource name.' });
      return;
    }

    const apiKey = getMapsApiKey();
    if (!apiKey) {
      res.status(503).json({ error: 'Maps API key unavailable.' });
      return;
    }

    try {
      const upstream = await fetch(
        `https://places.googleapis.com/v1/${rawName}/media?maxWidthPx=${maxWidthPx}`,
        {
          headers: {
            'X-Goog-Api-Key': apiKey,
            'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
          },
          redirect: 'follow',
        }
      );

      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      const arrayBuf = await upstream.arrayBuffer();
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'private, max-age=1800');
      res.send(Buffer.from(arrayBuf));
    } catch {
      res.status(502).end();
    }
  });

  app.get('/api/places/:placeId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const placeId = String(req.params.placeId || '').trim();
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(placeId)) {
      res.status(400).json({ error: 'Invalid place identifier.' });
      return;
    }

    const lat = req.query.lat ? Number(req.query.lat) : null;
    const lng = req.query.lng ? Number(req.query.lng) : null;

    try {
      const place = await getRealPlaceDetails(
        placeId,
        Number.isFinite(lat) ? lat : null,
        Number.isFinite(lng) ? lng : null
      );
      const db = loadDb();
      db.featureUsage.placeDetailsViews += 1;
      saveDb(db);
      res.json({ place });
    } catch (err) {
      const msg =
        err instanceof MapsApiError ? err.message : 'Unable to fetch place details.';
      recordAggregateError('place_details', msg);
      if (err instanceof MapsApiError) {
        res.status(err.status).json({ error: err.message, quotaExceeded: err.quotaExceeded });
        return;
      }
      res.status(500).json({ error: 'Unable to fetch place details.' });
    }
  });

  // --- AI Voice Assistant ---
  app.post('/api/assistant/converse', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { message, history, location, recentPlaces, inputMode } = (req.body || {}) as {
      message?: string;
      history?: Array<{ role: 'user' | 'assistant'; text: string }>;
      location?: {
        lat: number | null;
        lng: number | null;
        areaLabel: string;
        mode: string;
      };
      recentPlaces?: Array<any>;
      inputMode?: 'voice' | 'text';
    };

    const cleanMsg = typeof message === 'string' ? message.trim() : '';
    if (!cleanMsg || cleanMsg.length > 1000) {
      res.status(400).json({ error: 'Please say or type a message for TALKIE TALKIE.' });
      return;
    }

    const resolvedInputMode: 'voice' | 'text' =
      inputMode === 'voice' ? 'voice' : 'text';

    try {
      const result = await converseWithTalkie({
        userName: req.authUser!.fullName.split(' ')[0] || req.authUser!.fullName,
        message: cleanMsg,
        history: Array.isArray(history) ? history : [],
        location: location || {
          lat: null,
          lng: null,
          areaLabel: 'Location unavailable',
          mode: 'unset',
        },
        recentPlaces: Array.isArray(recentPlaces) ? recentPlaces : [],
      });

      const db = loadDb();
      db.featureUsage.voiceConversations += 1;
      if (result.categorySearched) {
        db.searchLogs.push({
          id: crypto.randomUUID(),
          userId: req.authUser!.id,
          category: result.categorySearched,
          city: (location?.areaLabel || req.authUser!.city || 'Unknown')
            .split(',')[0]
            .trim(),
          inputMode: resolvedInputMode,
          resultCount: result.places.length,
          createdAt: new Date().toISOString(),
        });
      }
      saveDb(db);

      res.json(result);
    } catch (err) {
      console.error('Assistant error:', err);
      const errMsg =
        err instanceof Error ? err.message : 'Unable to reach TALKIE TALKIE right now.';
      recordAggregateError('assistant', errMsg);
      res.status(500).json({ error: errMsg });
    }
  });

  // --- Built-in Speech Transcription & Natural Female TTS ---
  app.post('/api/voice/transcribe', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { audioBase64, mimeType } = (req.body || {}) as {
      audioBase64?: string;
      mimeType?: string;
    };
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      res.status(400).json({ error: 'Audio payload is required.' });
      return;
    }
    try {
      const text = await transcribeAudioWithGemini(audioBase64, mimeType || 'audio/webm');
      res.json({ text });
    } catch (err) {
      console.error('Transcription error:', err);
      const msg = err instanceof Error ? err.message : 'Unable to transcribe audio.';
      recordAggregateError('speech_transcribe', msg);
      res.status(500).json({ error: 'Unable to transcribe audio right now.' });
    }
  });

  app.post('/api/voice/tts', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { text } = (req.body || {}) as { text?: string };
    const cleanText = typeof text === 'string' ? text.trim() : '';
    if (!cleanText) {
      res.status(400).json({ error: 'Text is required for speech output.' });
      return;
    }

    try {
      const wavBuffer = await synthesizeFemaleVoiceWithGemini(cleanText);
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'no-store');
      res.send(wavBuffer);
    } catch (err) {
      console.error('Female TTS error:', err);
      const msg = err instanceof Error ? err.message : 'Female TTS synthesis failed.';
      recordAggregateError('voice_tts', msg);
      res.status(500).json({ error: 'Unable to synthesize speech right now.' });
    }
  });

  // --- Privacy-Safe Feature & Client Error Event Tracking ---
  app.post('/api/analytics/event', requireAuth, (req: AuthenticatedRequest, res) => {
    const { eventType, source, message } = (req.body || {}) as {
      eventType?: 'external_maps_opened' | 'client_error';
      source?: string;
      message?: string;
    };

    if (eventType === 'external_maps_opened') {
      const db = loadDb();
      db.featureUsage.externalMapsOpened += 1;
      saveDb(db);
      res.json({ ok: true });
      return;
    }

    if (eventType === 'client_error' && typeof message === 'string' && message.trim()) {
      recordAggregateError(
        typeof source === 'string' && source.trim() ? source.trim() : 'client',
        message.trim()
      );
      res.json({ ok: true });
      return;
    }

    res.status(400).json({ error: 'Invalid analytics event.' });
  });

  // --- Protected Admin Analytics Dashboard ---
  app.get('/api/admin/status', requireAuth, (_req, res) => {
    const db = loadDb();
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    res.json({
      envPasscodeConfigured: Boolean(envPasscode),
      claimed: Boolean(db.adminSetup.adminClaimedHash),
    });
  });

  app.post('/api/admin/claim', requireAuth, (req: AuthenticatedRequest, res) => {
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPasscode) {
      res.status(409).json({
        error: 'Admin passcode is managed via server environment configuration.',
      });
      return;
    }
    const db = loadDb();
    if (db.adminSetup.adminClaimedHash) {
      res.status(409).json({
        error: 'Admin password has already been claimed. Please sign in with it.',
      });
      return;
    }

    const { passcode } = (req.body || {}) as { passcode?: string };
    const clean = typeof passcode === 'string' ? passcode.trim() : '';
    if (clean.length < 6 || clean.length > 128) {
      res.status(400).json({ error: 'Admin password must be at least 6 characters.' });
      return;
    }

    const { hash, salt } = hashPassword(clean);
    db.adminSetup.adminClaimedHash = hash;
    db.adminSetup.adminSalt = salt;
    saveDb(db);

    const adminToken = signToken({
      sub: req.authUser!.id,
      role: 'admin',
      adminScope: true,
      exp: Date.now() + 1000 * 60 * 60 * 4,
    });
    res.status(201).json({ adminToken });
  });

  app.post('/api/admin/unlock', requireAuth, (req: AuthenticatedRequest, res) => {
    const { passcode } = (req.body || {}) as { passcode?: string };
    const clean = typeof passcode === 'string' ? passcode.trim() : '';
    if (!clean) {
      res.status(400).json({ error: 'Please enter the admin passcode.' });
      return;
    }

    const db = loadDb();
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();

    let authorized = false;
    if (envPasscode) {
      const a = Buffer.from(clean, 'utf8');
      const b = Buffer.from(envPasscode, 'utf8');
      authorized = a.length === b.length && crypto.timingSafeEqual(a, b);
    } else if (db.adminSetup.adminClaimedHash && db.adminSetup.adminSalt) {
      authorized = verifyPassword(
        clean,
        db.adminSetup.adminClaimedHash,
        db.adminSetup.adminSalt
      );
    }

    if (!authorized) {
      res.status(401).json({ error: 'Incorrect admin passcode.' });
      return;
    }

    const adminToken = signToken({
      sub: req.authUser!.id,
      role: 'admin',
      adminScope: true,
      exp: Date.now() + 1000 * 60 * 60 * 4,
    });
    res.json({ adminToken });
  });

  app.get('/api/admin/analytics', requireAuth, (req: AuthenticatedRequest, res) => {
    const adminHeader = req.headers['x-admin-token'];
    const adminToken = typeof adminHeader === 'string' ? adminHeader.trim() : '';
    const adminPayload = adminToken ? verifyToken(adminToken) : null;

    if (!adminPayload || !adminPayload.adminScope || adminPayload.sub !== req.authUser!.id) {
      res.status(403).json({ error: 'Admin verification required.' });
      return;
    }

    const db = loadDb();
    const now = Date.now();
    const oneDayMs = 24 * 60 * 60 * 1000;
    const sevenDaysMs = 7 * oneDayMs;

    const newRegistrations24h = db.users.filter((u) => {
      const t = Date.parse(u.createdAt);
      return Number.isFinite(t) && now - t <= oneDayMs;
    }).length;

    const newRegistrations7d = db.users.filter((u) => {
      const t = Date.parse(u.createdAt);
      return Number.isFinite(t) && now - t <= sevenDaysMs;
    }).length;

    const activeUsers = db.users.filter((u) => {
      const t = Date.parse(u.lastActiveAt || u.createdAt);
      return Number.isFinite(t) && now - t <= sevenDaysMs;
    }).length;

    let voiceSearches = 0;
    let typedSearches = 0;
    const catCounts: Record<string, number> = {};
    for (const log of db.searchLogs) {
      if (log.inputMode === 'voice') {
        voiceSearches += 1;
      } else {
        typedSearches += 1;
      }
      const cat = log.category || 'Explore';
      catCounts[cat] = (catCounts[cat] || 0) + 1;
    }

    const cityCounts: Record<string, number> = {};
    for (const user of db.users) {
      const city = user.city || 'Unknown';
      cityCounts[city] = (cityCounts[city] || 0) + 1;
    }

    const topCategories = Object.entries(catCounts)
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    const topCities = Object.entries(cityCounts)
      .map(([city, count]) => ({ city, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    // Aggregate-only response: zero PII (no names, emails, conversations, or user IDs)
    res.json({
      analytics: {
        totalUsers: db.users.length,
        newRegistrations24h,
        newRegistrations7d,
        activeUsers,
        totalSearches: db.searchLogs.length,
        voiceSearches,
        typedSearches,
        topCategories,
        topCities,
        featureUsage: db.featureUsage,
        recentErrors: db.errorLogs.slice(0, 10),
      },
    });
  });

  // --- Vite Dev Middleware / Static Production Serve ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TALKIE TALKIE server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
