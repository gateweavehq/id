// Names go into invitations and are shown to people, and mail programs turn a written address into
// a link. A dot alone is no address ("Dr. Smith", "v2.0", "Node.js"), so a bare one is told by its
// ending, as mail programs tell it.

/** Every country ending, and the general ones people meet. */
const ENDINGS = `
	ac ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bm bn bo br bs bt
	bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg er
	es et eu fi fj fk fm fo fr ga gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht
	hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr
	ls lt lu lv ly ma mc md me mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng
	ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd
	se sg sh si sk sl sm sn so sr ss st su sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw
	tz ua ug uk us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw
	com net org edu gov mil int info biz pro app dev xyz online site shop top link click live cloud tech store
	website space fun icu vip win work world news page blog art club design digital email group
	agency solutions services support help login today zip mov рф рус укр бел 中国 中國 公司 网络 香港
	台灣 한국 भारत
`
	.trim()
	.split(/\s+/)
	.join("|");

const ADDRESS = new RegExp(
	[
		"://",
		"(?<![\\p{L}\\p{N}])www\\.[\\p{L}\\p{N}]",
		// A name, a dot and an ending.
		`[\\p{L}\\p{M}\\p{N}]\\.(?:xn--[a-z0-9-]{2,}|(?:${ENDINGS})(?![\\p{L}\\p{N}-]))`,
		// With a path, any ending of three letters or more.
		"[\\p{L}\\p{M}\\p{N}]\\.\\p{L}{3,}/",
		// An IPv4 address, not a longer run of numbers.
		"(?<![\\p{L}\\p{N}.])(?:\\d{1,3}\\.){3}\\d{1,3}(?![\\p{L}\\p{N}.])",
	].join("|"),
	"iu",
);

/** Whether the text holds something a mail program would show as a web address. */
export function holdsWebAddress(text: string): boolean {
	// Full-width letters, the ideographic full stop and joiners do not hide an address.
	const plain = text
		.normalize("NFKC")
		.replace(/\p{Cf}/gu, "")
		.replaceAll("。", ".");
	return ADDRESS.test(plain);
}
