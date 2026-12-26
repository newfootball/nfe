import { z } from "zod/mini";
import { ProfileIdSchema, validate } from "./profile-input";

export const FOLLOW_BATCH = 50;
const FollowTargetSchema = ProfileIdSchema;
const FollowStateSchema = z.strictObject({
	id: ProfileIdSchema.shape.id,
	following: z.boolean(),
});
const FollowListSchema = z.strictObject({
	direction: z.enum(["followers", "following"]),
	cursor: z._default(z.nullable(ProfileIdSchema.shape.id), null),
});
const FollowAmongSchema = z.strictObject({
	ids: z
		.array(ProfileIdSchema.shape.id)
		.check(z.minLength(1), z.maxLength(FOLLOW_BATCH)),
});
export const validateFollowTarget = (v: unknown) =>
	validate(FollowTargetSchema, v);
export const validateFollowState = (v: unknown) =>
	validate(FollowStateSchema, v);
export const validateFollowList = (v: unknown) => validate(FollowListSchema, v);
export const validateFollowAmong = (v: unknown) =>
	validate(FollowAmongSchema, v);
export type FollowInput = z.infer<typeof FollowStateSchema>;
export type FollowListInput = z.infer<typeof FollowListSchema>;
export type FollowAmongInput = z.infer<typeof FollowAmongSchema>;
