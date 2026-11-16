import { z } from "zod/mini";
import { type Validated, validate } from "./input";

const LoginSchema = z.strictObject({
	email: z.email().check(z.maxLength(254)),
	password: z.string().check(z.minLength(8), z.maxLength(256)),
});
const NameSchema = z.strictObject({
	name: z.string().check(z.trim(), z.minLength(1), z.maxLength(80)),
});
const SignupSchema = z.extend(LoginSchema, NameSchema.shape);

export type AuthInput<T> = Validated<T>;
export const validateLogin = (input: unknown) => validate(LoginSchema, input);
export const validateSignup = (input: unknown) => validate(SignupSchema, input);
export const validateName = (input: unknown) => validate(NameSchema, input);
