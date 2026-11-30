/** Convert a display name to an ASCII key containing only letters and underscores.
 * Empty output means the name contains no usable letters.
 */
export function nameToKey(name: string): string {
	return name
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/đ/g, 'd')
		.replace(/[^a-z]+/g, '_')
		.replace(/^_+|_+$/g, '')
		.slice(0, 63)
		.replace(/_+$/g, '');
}
