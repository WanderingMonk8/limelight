import type { ContactInteractionId } from '../interaction/ContactInteractionEngine';

export interface GauntletScenario {
  id: string;
  title: string;
  /** RP text fed to `inferContactInteractionsFromText` & `inferKissTargetFromText`. */
  text: string;
  /** Expected interaction IDs (for reporting / sanity checks). */
  expectedInteractions: ContactInteractionId[];
  /** Number of simulated seconds for this scenario. */
  durationSec: number;
  /** Starting distance between the two characters in meters. */
  startDist: number;
  /** Whether the shorter character initiates (tests upward reach / chin lift). */
  shorterInitiates?: boolean;
  /** Whether to include a second release beat at 65% of duration. */
  releaseAtRatio?: number;
  releaseText?: string;
}

export const GAUNTLET_SCENARIOS: GauntletScenario[] = [
  {
    id: 'hand_holding',
    title: 'Hand Holding',
    text: 'Elena takes her hand, holding hands gently between them.',
    expectedInteractions: ['hand_holding'],
    durationSec: 2.0,
    startDist: 1.0,
  },
  {
    id: 'handshake',
    title: 'Handshake',
    text: 'Elena offers a warm handshake, smiling brightly.',
    expectedInteractions: ['handshake'],
    durationSec: 2.0,
    startDist: 1.2,
  },
  {
    id: 'caress_taller_to_shorter',
    title: 'Caress Face (Taller → Shorter)',
    text: 'Elena reaches up, gently caressing her cheek.',
    expectedInteractions: ['caress_face'],
    durationSec: 2.0,
    startDist: 0.75,
  },
  {
    id: 'caress_shorter_to_taller',
    title: 'Caress Face (Shorter → Taller)',
    text: 'Maya smiles softly, gently caressing her cheek.',
    expectedInteractions: ['caress_face'],
    durationSec: 2.0,
    startDist: 0.75,
    shorterInitiates: true,
  },
  {
    id: 'hand_on_shoulder',
    title: 'Hand on Shoulder',
    text: 'Elena places a hand on her shoulder with gentle concern.',
    expectedInteractions: ['hand_on_shoulder'],
    durationSec: 2.0,
    startDist: 0.85,
  },
  {
    id: 'chin_lift',
    title: 'Chin Lift',
    text: 'Elena gently tilts her chin up to meet her eyes.',
    expectedInteractions: ['chin_lift'],
    durationSec: 2.0,
    startDist: 0.7,
  },
  {
    id: 'forehead_touch',
    title: 'Forehead Touch',
    text: 'They press their foreheads together for a lingering moment.',
    expectedInteractions: ['forehead_touch'],
    durationSec: 2.2,
    startDist: 0.65,
  },
  {
    id: 'hug',
    title: 'Hug',
    text: 'They pull each other into a warm hug.',
    expectedInteractions: ['hug'],
    durationSec: 2.2,
    startDist: 0.9,
  },
  {
    id: 'kiss_lips',
    title: 'Kiss (Lips-to-Lips)',
    text: 'They close the gap and kiss softly.',
    expectedInteractions: ['kiss'],
    durationSec: 2.4,
    startDist: 0.75,
  },
  {
    id: 'hug_and_kiss',
    title: 'Hug + Kiss (Multi-Channel)',
    text: 'They kiss softly as Elena wraps her arms around her in a warm hug.',
    expectedInteractions: ['kiss', 'hug'],
    durationSec: 2.6,
    startDist: 0.8,
  },
  {
    id: 'stretch_leg',
    title: 'Stretch Leg (Grounded Base)',
    text: 'Maya stretches her leg out with a quiet sigh of relief.',
    expectedInteractions: ['stretch_leg'],
    durationSec: 2.0,
    startDist: 1.2,
    shorterInitiates: true,
  },
  {
    id: 'kick',
    title: 'High Kick (Grounded Base)',
    text: 'Maya throws a sharp high kick.',
    expectedInteractions: ['kick'],
    durationSec: 1.8,
    startDist: 1.2,
    shorterInitiates: true,
  },
  {
    id: 'linger_and_release',
    title: 'Linger & Contextual Release',
    text: 'Elena gently caresses her cheek.',
    expectedInteractions: ['caress_face'],
    durationSec: 2.4,
    startDist: 0.65,
    releaseAtRatio: 0.55,
    releaseText: 'She lowers her hand and steps back.',
  },
];
