import { z } from 'zod';
import type { WardrobeSlot } from '../types/actor';

export const LocationResolutionModeSchema = z.enum(['continue', 'revisit', 'new_location']);
export type LocationResolutionMode = z.infer<typeof LocationResolutionModeSchema>;

export const RoomTemplateIdSchema = z.enum([
  'apartment_living',
  'bedroom_modern',
  'cafe_corner',
  'bathroom_tile',
  'office_desk',
  'bar_lounge',
]);
export type RoomTemplateId = z.infer<typeof RoomTemplateIdSchema>;

export const CameraFramingPresetSchema = z.enum([
  'wide',
  'medium_two_shot',
  'closeup',
  'over_shoulder',
  'low_angle',
  'high_angle',
]);

export const CameraMotionPresetSchema = z.enum([
  'none',
  'slow_dolly_in',
  'slow_orbit',
  'truck_pan',
  'handheld_subtle',
]);

export const MicroExpressionTypeSchema = z.enum([
  'flash_surprise',
  'jaw_clench',
  'lip_bite',
  'gaze_avert',
  'nose_scrunch',
  'brow_twitch',
  'tight_smile',
]);
export type MicroExpressionType = z.infer<typeof MicroExpressionTypeSchema>;

export const MicroExpressionCueSchema = z.object({
  actorId: z.string().min(1),
  type: MicroExpressionTypeSchema,
  /** Delay from start of beat in milliseconds. */
  delayMs: z.number().min(0).default(0),
  /** Intensity multiplier in [0, 1]. */
  intensity: z.number().min(0).max(1).default(0.85),
  /** Optional override for attack/hold/decay envelope (ms). */
  attackMs: z.number().min(20).max(500).optional(),
  holdMs: z.number().min(20).max(1500).optional(),
  decayMs: z.number().min(40).max(1500).optional(),
});
export type MicroExpressionCue = z.infer<typeof MicroExpressionCueSchema>;

export const PropsPatchOpSchema = z.object({
  op: z.enum(['add', 'move', 'remove']),
  propId: z.string().min(1),
  slot: z.string().optional(),
  kind: z.string().optional(),
  color: z.string().optional(),
  position: z.tuple([z.number(), z.number(), z.number()]).optional(),
  rotationY: z.number().optional(),
});
export type PropsPatchOp = z.infer<typeof PropsPatchOpSchema>;

export const UndressCueSchema = z.object({
  actorId: z.string().min(1),
  slot: z.enum([
    'outerwear',
    'top',
    'bottom',
    'full_body',
    'underwear',
    'legwear',
    'shoes',
  ] satisfies [WardrobeSlot, ...WardrobeSlot[]]),
  dropProp: z.boolean().default(true),
  partnerActorId: z.string().optional(),
});
export type UndressCue = z.infer<typeof UndressCueSchema>;

export const InteractionCueSchema = z.object({
  id: z.string().min(1),
  anchor: z.string().min(1),
  roleA: z.string().min(1),
  roleB: z.string().min(1),
  pace: z.number().min(0.2).max(3).default(1),
});
export type InteractionCue = z.infer<typeof InteractionCueSchema>;

export const CameraCueSchema = z.object({
  framing: CameraFramingPresetSchema.default('medium_two_shot'),
  motion: CameraMotionPresetSchema.default('none'),
  targetActorId: z.string().optional(),
  secondaryActorId: z.string().optional(),
});
export type CameraCue = z.infer<typeof CameraCueSchema>;

export const ActorBeatStateSchema = z.object({
  actorId: z.string().min(1),
  anchor: z.string().optional(),
  pose: z.string().optional(),
  emotion: z.string().optional(),
  heldProp: z.string().nullable().optional(),
  wetness: z.number().min(0).max(1).optional(),
  soapiness: z.number().min(0).max(1).optional(),
});
export type ActorBeatState = z.infer<typeof ActorBeatStateSchema>;

export const BeatSchema = z.object({
  beatId: z.string().min(1),
  kind: z.enum(['dialogue', 'action', 'narration']),
  /** Matching segment index from `custom_voice:playback-plan` (for dialogue beats). */
  segmentIndex: z.number().int().min(0).optional(),
  speaker: z.string().optional(),
  text: z.string().optional(),
  /** Natural clip duration in ms for action/narration beats (or initial estimate for dialogue). */
  durationMs: z.number().min(200).default(1800),
  camera: CameraCueSchema.optional(),
  actors: z.array(ActorBeatStateSchema).default([]),
  micros: z.array(MicroExpressionCueSchema).default([]),
  propsPatch: z.array(PropsPatchOpSchema).default([]),
  undress: z.array(UndressCueSchema).default([]),
  interaction: InteractionCueSchema.optional(),
});
export type DirectorBeat = z.infer<typeof BeatSchema>;

export const LightingPresetSchema = z.enum([
  'day',
  'sunset',
  'night',
  'warm_lamp',
  'cool_office',
  'rainy',
]);
export type LightingPreset = z.infer<typeof LightingPresetSchema>;

export const SceneDirectiveSchema = z.object({
  sceneId: z.string().min(1),
  title: z.string().min(1),
  locationMode: LocationResolutionModeSchema.default('continue'),
  locationId: z.string().min(1),
  locationName: z.string().optional(),
  templateId: RoomTemplateIdSchema.optional(),
  lighting: LightingPresetSchema.default('day'),
  wallTint: z.string().optional(),
  floorTint: z.string().optional(),
  beats: z.array(BeatSchema).min(1),
});
export type SceneDirective = z.infer<typeof SceneDirectiveSchema>;

export const DirectorBeatSheetSchema = z.object({
  messageId: z.string().min(1),
  swipeId: z.string().default('0'),
  scenes: z.array(SceneDirectiveSchema).min(1),
});
export type DirectorBeatSheet = z.infer<typeof DirectorBeatSheetSchema>;
