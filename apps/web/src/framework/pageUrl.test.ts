import { expect, test } from "bun:test";
import { z } from "zod";
import { pageUrl } from "./pageUrl";

const things = pageUrl(
  "/things",
  z.object({
    tags: z.codec(z.string().optional(), z.array(z.string()), {
      decode: (value) => (value ? value.split(",") : []),
      encode: (list) => (list.length === 0 ? undefined : list.join(",")),
    }),
  }),
);

test("a list is one value with bare commas between its items", () => {
  expect(things.read("http://tid.test/things?tags=a,b")?.tags).toEqual(["a", "b"]);
  expect(things.read("http://tid.test/things?tags=a%2Cb")?.tags).toEqual(["a", "b"]);
  expect(things.path({ tags: ["a", "b"] })).toBe("/things?tags=a,b");
  expect(things.path({ tags: [] })).toBe("/things");
});

test("a repeated name, as checkboxes submit it, reads as a list", () => {
  expect(things.read("http://tid.test/things?tags=a&tags=b")?.tags).toEqual(["a", "b"]);
});
