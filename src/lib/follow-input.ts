import { z } from "zod/mini";
import { ProfileIdSchema, validate } from "./profile-input";

export const FollowTargetSchema = ProfileIdSchema;
export const FollowStateSchema = z.strictObject({
	id: ProfileIdSchema.shape.id,
	following: z.boolean(),
});
export const FollowListSchema = z.strictObject({
	direction: z.enum(["followers", "following"]),
	cursor: z._default(z.nullable(ProfileIdSchema.shape.id), null),
});
export const validateFollowTarget = (v: unknown) =>
	validate(FollowTargetSchema, v);
export const validateFollowState = (v: unknown) =>
	validate(FollowStateSchema, v);
export const validateFollowList = (v: unknown) => validate(FollowListSchema, v);
export type FollowInput = z.infer<typeof FollowStateSchema>;
export type FollowListInput = z.infer<typeof FollowListSchema>;
