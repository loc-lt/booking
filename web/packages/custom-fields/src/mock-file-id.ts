/**
 * `file`/`multi_file` fields store a file id (docs/domain/configuration.md),
 * and there's no real upload backend to hand us one yet. This encodes the
 * chosen file's name into the id itself so the UI can show something
 * readable without a separate lookup — purely a mock convenience; a real
 * upload backend would return an opaque id and the name would come from a
 * file metadata lookup instead.
 */
const SEPARATOR = '::';

export function createMockFileId(fileName: string): string {
	return `${crypto.randomUUID()}${SEPARATOR}${fileName}`;
}

export function mockFileName(fileId: string): string {
	const separatorIndex = fileId.indexOf(SEPARATOR);
	return separatorIndex === -1 ? fileId : fileId.slice(separatorIndex + SEPARATOR.length);
}
