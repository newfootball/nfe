import { describe, expect, test } from "bun:test";
import { avatarPhoto, initials } from "../src/lib/avatar";

describe("avatar", () => {
	test("initials take the first letter of the first two words", () => {
		expect(initials("Kylian Mbappé")).toBe("KM");
		expect(initials("  jean   pierre  papin ")).toBe("JP");
		expect(initials("zidane")).toBe("Z");
		expect(initials("élodie ølsen")).toBe("ÉØ");
		expect(initials("@nfe fan")).toBe("NF");
		expect(initials("")).toBe("");
		expect(initials(null)).toBe("");
	});
	test("the NFE crest never counts as a profile photo", () => {
		expect(avatarPhoto("/logo.svg")).toBeNull();
		expect(avatarPhoto("/logo.webp")).toBeNull();
		expect(avatarPhoto(null)).toBeNull();
		expect(avatarPhoto("")).toBeNull();
		expect(avatarPhoto("/media/abc")).toBe("/media/abc");
	});
});
