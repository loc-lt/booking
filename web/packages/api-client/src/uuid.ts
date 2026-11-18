const RAND_A_BITS = 12n;
const RAND_B_BITS = 62n;
const MONOTONIC_RAND_BITS = RAND_A_BITS + RAND_B_BITS;
const MAX_MONOTONIC_RAND = (1n << MONOTONIC_RAND_BITS) - 1n;

function randomBits(bits: bigint): bigint {
	const bytes = new Uint8Array(Number((bits + 7n) / 8n));
	crypto.getRandomValues(bytes);
	let value = 0n;
	for (const byte of bytes) value = (value << 8n) | BigInt(byte);
	return value & ((1n << bits) - 1n);
}

let lastTimestampMs = -1n;
let lastRand = 0n;

/**
 * RFC 9562 UUIDv7: a 48-bit big-endian ms timestamp, version nibble 0x7, and
 * 74 random bits (rand_a + rand_b) with the variant bits set. Monotonic
 * within the same millisecond by incrementing those random bits as a counter
 * instead of redrawing them each call — `Date.now()`'s ms resolution alone
 * can't order ids minted in the same millisecond, and seed/demo data relies
 * on creation order matching id order.
 */
export function uuidv7(): string {
	let timestampMs = BigInt(Date.now());
	let rand: bigint;

	if (timestampMs > lastTimestampMs) {
		rand = randomBits(MONOTONIC_RAND_BITS);
	} else {
		timestampMs = lastTimestampMs;
		rand = lastRand + 1n;
		if (rand > MAX_MONOTONIC_RAND) {
			// Exhausted the counter inside one millisecond (vanishingly
			// unlikely) — borrow the next one rather than wrap and lose order.
			timestampMs += 1n;
			rand = randomBits(MONOTONIC_RAND_BITS);
		}
	}

	lastTimestampMs = timestampMs;
	lastRand = rand;

	const randA = (rand >> RAND_B_BITS) & ((1n << RAND_A_BITS) - 1n);
	const randB = rand & ((1n << RAND_B_BITS) - 1n);

	const group1 = (timestampMs >> 16n) & 0xffffffffn;
	const group2 = timestampMs & 0xffffn;
	const group3 = 0x7000n | randA;
	const group4 = 0x8000n | (randB >> 48n);
	const group5 = randB & 0xffffffffffffn;

	const hex = (value: bigint, digits: number) => value.toString(16).padStart(digits, '0');

	return `${hex(group1, 8)}-${hex(group2, 4)}-${hex(group3, 4)}-${hex(group4, 4)}-${hex(group5, 12)}`;
}
