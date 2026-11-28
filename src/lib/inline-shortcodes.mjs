const shortcodeDefinitions = [{ token: ':ig:', name: 'instagram' }];

const shortcodePattern = new RegExp(
	shortcodeDefinitions.map(({ token }) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
	'gu',
);

/** @param {string} value @param {boolean} [enabled] @returns {Array<{ type: 'text'; value: string } | { type: 'shortcode'; name: string }>} */
export function splitInlineShortcodes(value, enabled = true) {
	if (!enabled) return [{ type: 'text', value }];

	const segments = [];
	let lastIndex = 0;
	for (const match of value.matchAll(shortcodePattern)) {
		const index = match.index ?? 0;
		const definition = shortcodeDefinitions.find(({ token }) => token === match[0]);
		if (!definition) continue;

		const previous = value[index - 1] ?? '';
		const next = value[index + match[0].length] ?? '';
		const wordBeforeToken = value.slice(Math.max(value.lastIndexOf(' ', index - 1), value.lastIndexOf('\n', index - 1)) + 1, index);
		const hasWordBoundaries = (!previous || /[\s(\[\{"'“‘—–-]/u.test(previous))
			&& (!next || /[\s)\]}.,!?;:'"”’—–-]/u.test(next));
		const isUrlText = /^(?:https?:\/\/|www\.)/iu.test(wordBeforeToken);
		if (!hasWordBoundaries || isUrlText) continue;

		if (index > lastIndex) segments.push({ type: 'text', value: value.slice(lastIndex, index) });
		segments.push({ type: 'shortcode', name: definition.name });
		lastIndex = index + match[0].length;
	}
	if (lastIndex < value.length || segments.length === 0) {
		segments.push({ type: 'text', value: value.slice(lastIndex) });
	}
	return segments;
}
