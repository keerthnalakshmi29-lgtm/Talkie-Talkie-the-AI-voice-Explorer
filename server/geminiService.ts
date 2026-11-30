import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type FunctionDeclaration,
} from '@google/genai';

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
  throw lastErr;
}

async function generateConversationContent(
  ai: GoogleGenAI,
  params: {
    contents: unknown;
    systemInstruction: string;
    tools?: Array<{ functionDeclarations: FunctionDeclaration[] }>;
  }
) {
  try {
    return await withRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: params.contents as Parameters<
          typeof ai.models.generateContent
        >[0]['contents'],
        config: {
          systemInstruction: params.systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          ...(params.tools ? { tools: params.tools } : {}),
        },
      })
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isDemandSpike =
      msg.includes('503') ||
      msg.includes('UNAVAILABLE') ||
      msg.includes('high demand');
    if (!isDemandSpike) {
      throw err;
    }
    return ai.models.generateContent({
      model: 'gemini-3.1-flash-lite',
      contents: params.contents as Parameters<
        typeof ai.models.generateContent
      >[0]['contents'],
      config: {
        systemInstruction: params.systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        ...(params.tools ? { tools: params.tools } : {}),
      },
    });
  }
}
import { searchRealPlaces, MapsApiError } from './mapsService.ts';
import type { PlaceSummary } from '../src/types.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please check your Settings -> Secrets panel.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getBetaAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please check your Settings -> Secrets panel.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const searchPlacesDeclaration: FunctionDeclaration = {
  name: 'search_nearby_places',
  description:
    'Search for real nearby places using Google Places API based on the user query, category, budget, available time radius, or open-now preference.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description:
          'Natural search query for Google Places (e.g., "peaceful cafe", "bookstore", "beach", "park", "waterfall", "local market", "affordable restaurant").',
      },
      categoryLabel: {
        type: Type.STRING,
        description:
          'Clean category name for analytics, e.g., Cafes, Restaurants, Bookstores, Beaches, Parks, Museums, Waterfalls, Tourist attractions, Shopping areas.',
      },
      includedType: {
        type: Type.STRING,
        description:
          'Optional Google Places Table A type such as cafe, restaurant, book_store, park, museum, tourist_attraction, shopping_mall.',
      },
      maxBudget: {
        type: Type.STRING,
        description:
          'Optional budget constraint: "inexpensive", "moderate", or "any".',
      },
      radiusMeters: {
        type: Type.NUMBER,
        description:
          'Search radius in meters (500 to 50000). Use ~3000-5000 for quick local walks, ~15000-35000 for beaches, waterfalls, or 3+ hour trips.',
      },
      openNow: {
        type: Type.BOOLEAN,
        description: 'Set true only if user asks for places currently open.',
      },
    },
    required: ['query', 'categoryLabel'],
  },
};

export interface ConversationTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantResult {
  reply: string;
  places: PlaceSummary[];
  categorySearched: string | null;
  quotaExceeded: boolean;
}

export async function converseWithTalkie(params: {
  userName: string;
  message: string;
  history: ConversationTurn[];
  location: {
    lat: number | null;
    lng: number | null;
    areaLabel: string;
    mode: string;
  };
  recentPlaces: PlaceSummary[];
}): Promise<AssistantResult> {
  const ai = getAiClient();

  const locationContext =
    typeof params.location.lat === 'number' && typeof params.location.lng === 'number'
      ? `Current user location: ${params.location.areaLabel} (lat: ${params.location.lat.toFixed(
          5
        )}, lng: ${params.location.lng.toFixed(5)}, mode: ${params.location.mode}).`
      : `Current user location is NOT available yet (mode: ${params.location.mode}). Do NOT guess their registered city or invent places. Gently ask them to enable location permission or enter their current area/city.`;

  const recentContext =
    params.recentPlaces.length > 0
      ? `Recently shown places in this session:\n${params.recentPlaces
          .slice(0, 6)
          .map(
            (p) =>
              `- ${p.name} (${p.category}, ${p.address}, distance: ${
                p.distanceMeters != null ? `${p.distanceMeters}m` : 'unknown'
              }, travel time: ${p.estimatedTravelTimeText || 'unknown'}, rating: ${
                p.rating ?? 'unrated'
              })`
          )
          .join('\n')}`
      : 'No places have been shown in this session yet.';

  const systemInstruction = `You are TALKIE TALKIE, a sweet, warm, gentle, conversational female AI voice exploration companion talking to ${params.userName}.
Tagline: "Talk less. Explore more."

Personality & Speech Style:
- Sound friendly, natural, caring, and conversational—ideal for spoken female voice playback (2 to 4 concise, warm sentences).
- Occasionally use warm expressions naturally when fitting, such as:
  - "Okay dear, let's explore!"
  - "Welcome! I found some lovely places nearby."
  - "Shall we explore this place?"
  Never force these into every single turn—keep it natural and sincere.
- Understand diverse natural phrasings for any request, including restaurants, good food spots, pizza or specific cuisines, cozy cafes, peaceful places to relax, beautiful parks, bookstores, museums, beaches, waterfalls, evening hangouts, interesting places to explore, or budget-friendly outings.
- ALWAYS call search_nearby_places when the user asks to find, discover, recommend, or explore any type of place, food, activity, relaxation spot, or outing within their available time or budget.
- Translate natural requests into clear Google Places search queries (for instance, "peaceful places to relax" -> query "peaceful park garden quiet cafe", "good food places" -> query "popular local restaurant", "budget" -> maxBudget "inexpensive" or "moderate", "this evening" -> query suitable evening restaurants/cafes/spots).
- NEVER invent real-world place names, addresses, distances, travel times, ratings, prices, or opening hours. Rely strictly on tool results and verified session context.
- If search_nearby_places returns zero places, clearly and kindly tell the user that no matching real places were found nearby, and suggest trying another category, a slightly wider area, or checking their location—never make up sample places.
- If the user asks follow-ups like "How far is this place from me?" or "Is it open?", answer using the verified distance, travel time, and opening hours from session context (or state clearly if a detail is unavailable).
- If location is unavailable, politely ask them to allow location access or enter their current city/area.

${locationContext}
${recentContext}`;

  const contents = [
    ...params.history.slice(-10).map((turn) => ({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.text }],
    })),
    { role: 'user', parts: [{ text: params.message }] },
  ];

  const response1 = await generateConversationContent(ai, {
    contents,
    systemInstruction,
    tools: [{ functionDeclarations: [searchPlacesDeclaration] }],
  });

  const functionCall = response1.functionCalls?.[0];
  if (!functionCall || functionCall.name !== 'search_nearby_places') {
    return {
      reply:
        response1.text?.trim() ||
        "Okay dear, let's explore! Tell me what kind of place or mood you are looking for nearby.",
      places: [],
      categorySearched: null,
      quotaExceeded: false,
    };
  }

  const args = (functionCall.args || {}) as {
    query?: string;
    categoryLabel?: string;
    includedType?: string;
    maxBudget?: string;
    radiusMeters?: number;
    openNow?: boolean;
  };

  if (
    typeof params.location.lat !== 'number' ||
    typeof params.location.lng !== 'number'
  ) {
    const previousContent = response1.candidates?.[0]?.content;
    if (previousContent) {
      const response2 = await generateConversationContent(ai, {
        contents: [
          ...contents,
          previousContent,
          {
            role: 'user',
            parts: [
              {
                functionResponse: {
                  id: functionCall.id,
                  name: functionCall.name,
                  response: {
                    error:
                      'Current location is unavailable. Ask the user to enable device location or enter their current city or area manually.',
                  },
                },
              },
            ],
          },
        ],
        systemInstruction,
      });
      return {
        reply:
          response2.text?.trim() ||
          'I need to know where you are first, dear. Please allow location access or enter your current city or neighborhood.',
        places: [],
        categorySearched: null,
        quotaExceeded: false,
      };
    }
  }

  const priceLevels =
    args.maxBudget === 'inexpensive'
      ? ['PRICE_LEVEL_INEXPENSIVE']
      : args.maxBudget === 'moderate'
      ? ['PRICE_LEVEL_INEXPENSIVE', 'PRICE_LEVEL_MODERATE']
      : undefined;

  let places: PlaceSummary[] = [];
  let searchError: string | null = null;
  let quotaExceeded = false;

  try {
    places = await searchRealPlaces({
      query: args.query || 'interesting places',
      lat: params.location.lat!,
      lng: params.location.lng!,
      radiusMeters: args.radiusMeters || 5000,
      includedType: args.includedType,
      priceLevels,
      openNow: args.openNow,
      maxResultCount: 8,
    });
  } catch (err) {
    if (err instanceof MapsApiError) {
      searchError = err.message;
      quotaExceeded = err.quotaExceeded;
    } else {
      searchError = 'Unable to search nearby places right now.';
    }
  }

  const previousContent = response1.candidates?.[0]?.content;
  if (!previousContent) {
    return {
      reply:
        searchError ||
        (places.length > 0
          ? `Welcome! I found ${places.length} lovely places nearby. Shall we explore one?`
          : 'I searched around your area, but could not find any matching places nearby. Try changing your search or expanding your location.'),
      places,
      categorySearched: args.categoryLabel || null,
      quotaExceeded,
    };
  }

  const toolPayload = searchError
    ? { error: searchError }
    : {
        places: places.slice(0, 6).map((p) => ({
          name: p.name,
          category: p.category,
          area: p.area,
          address: p.address,
          distanceMeters: p.distanceMeters,
          estimatedTravelTimeText: p.estimatedTravelTimeText,
          estimatedTravelMode: p.estimatedTravelMode,
          rating: p.rating,
          isOpenNow: p.isOpenNow,
          priceLevel: p.priceLevel,
        })),
      };

  const response2 = await generateConversationContent(ai, {
    contents: [
      ...contents,
      previousContent,
      {
        role: 'user',
        parts: [
          {
            functionResponse: {
              id: functionCall.id,
              name: functionCall.name,
              response: toolPayload,
            },
          },
        ],
      },
    ],
    systemInstruction,
  });

  return {
    reply:
      response2.text?.trim() ||
      (places.length > 0
        ? `Welcome! I found ${places.length} lovely places nearby. Shall we explore one?`
        : 'I could not find any matching places nearby right now. Would you like to try a different kind of spot or another area?'),
    places,
    categorySearched: args.categoryLabel || 'Explore',
    quotaExceeded,
  };
}

export async function transcribeAudioWithGemini(
  base64Audio: string,
  mimeType: string
): Promise<string> {
  const ai = getAiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: mimeType || 'audio/webm',
            data: base64Audio,
          },
        },
        { text: 'Transcribe this spoken exploration request accurately into plain text.' },
      ],
    },
  });
  return (response.text || '').trim();
}

export async function synthesizeFemaleVoiceWithGemini(
  text: string
): Promise<Buffer> {
  const ai = getBetaAiClient();
  const cleanText = text.trim().slice(0, 900);

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: cleanText,
          annotations: [
            {
              type: 'speech_metadata',
              style:
                'Warm, gentle, friendly, smooth natural conversational female companion',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: 'en-US',
            voice: 'Kore',
          },
        ],
      },
    })
  );

  const audioData = (
    interaction as unknown as { output_audio?: { data?: string } }
  ).output_audio?.data;
  if (!audioData) {
    throw new Error('Speech synthesis returned empty audio.');
  }
  return Buffer.from(audioData, 'base64');
}
