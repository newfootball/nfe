import { expect, test } from "bun:test";
import { imageDTO, isAdult } from "../src/lib/message-image-policy";

const now = new Date("2027-01-02T12:00:00.000Z");
test("images are for adults: the eighteenth birthday counts, no date does not", () => {
	expect(isAdult("2009-01-02T00:00:00.000+00:00", now)).toBe(true);
	expect(isAdult("2009-01-03T00:00:00.000+00:00", now)).toBe(false);
	expect(isAdult("1990-06-01T00:00:00.000+00:00", now)).toBe(true);
	for (const unknown of [null, undefined, "", "soon"])
		expect(isAdult(unknown, now)).toBe(false);
});
test("the image projection only carries its id and size", () => {
	expect(
		imageDTO({
			$id: "message",
			assetId: "picture",
			width: 800,
			height: 600,
			fromUserId: "A",
		} as never),
	).toEqual({ id: "picture", width: 800, height: 600 });
});
