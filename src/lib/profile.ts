import { createServerFn } from "@tanstack/react-start";
import {
	changeUserType,
	completeOnboarding,
	editAvailability,
	editProfile,
	initializeProfile,
	readOwnProfile,
	readPublicProfile,
} from "./profile.server";
import {
	validateAvailability,
	validateEdit,
	validateEmpty,
	validateOnboarding,
	validateProfileId,
	validateUserTypeChange,
	validateVerificationDecision,
} from "./profile-input";
import {
	decideVerification,
	listVerifications,
} from "./profile-verification.server";
export const getOwnProfile = createServerFn({ method: "GET" }).handler(() =>
	readOwnProfile(),
);
export const initProfile = createServerFn({ method: "POST" })
	.validator(validateEmpty)
	.handler(({ data }) => initializeProfile(data));
export const saveOnboarding = createServerFn({ method: "POST" })
	.validator(validateOnboarding)
	.handler(({ data }) => completeOnboarding(data));
export const saveProfile = createServerFn({ method: "POST" })
	.validator(validateEdit)
	.handler(({ data }) => editProfile(data));
export const saveAvailability = createServerFn({ method: "POST" })
	.validator(validateAvailability)
	.handler(({ data }) => editAvailability(data));
export const getPublicProfile = createServerFn({ method: "GET" })
	.validator(validateProfileId)
	.handler(({ data }) => readPublicProfile(data));
export const updateUserType = createServerFn({ method: "POST" })
	.validator(validateUserTypeChange)
	.handler(({ data }) => changeUserType(data));
export const getVerifications = createServerFn({ method: "GET" }).handler(() =>
	listVerifications(),
);
export const decideScoutVerification = createServerFn({ method: "POST" })
	.validator(validateVerificationDecision)
	.handler(({ data }) => decideVerification(data));
