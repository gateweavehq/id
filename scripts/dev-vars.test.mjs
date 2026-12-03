import assert from "node:assert/strict";
import test from "node:test";
import { parseDevVars } from "./dev-vars.mjs";

test("parses dotenv spacing, quotes and trailing comments", () => {
	assert.deepEqual(
		parseDevVars(`A = plain
B="quoted value" # local
C='single quoted'
D=plain # comment
# ignored
E = "1x00000000000000000000BB"
F=plain#comment
G="double#quoted"#comment
H='single#quoted'#comment
I=#comment
`),
		{
			A: "plain",
			B: "quoted value",
			C: "single quoted",
			D: "plain",
			E: "1x00000000000000000000BB",
			F: "plain",
			G: "double#quoted",
			H: "single#quoted",
			I: "",
		},
	);
});
