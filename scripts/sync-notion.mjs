import { access, mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertUniqueProjectSlugs, createProjectSlug } from '../src/lib/project-slug.mjs';

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const databaseId = '3f5acef2-5da8-80fd-b929-d1ef367663f9';
const notionVersion = '2026-03-11';
const apiBase = 'https://api.notion.com/v1';
const token = process.env.NOTION_API_KEY;
const generatedFile = path.join(rootDirectory, '.astro', 'notion-projects.generated.ts');
const syncStatusFile = path.join(rootDirectory, '.astro', 'notion-sync-status.generated.ts');

async function atomicWrite(filePath, contents) {
	await mkdir(path.dirname(filePath), { recursive: true });
	const temporaryFile = `${filePath}.${process.pid}.tmp`;
	await writeFile(temporaryFile, contents);
	await rename(temporaryFile, filePath);
}

async function writeGeneratedProjects(projects) {
	await atomicWrite(generatedFile, `export const projects = ${JSON.stringify(projects, null, 2)};\n`);
}

async function writeSyncStatus(status) {
	await atomicWrite(syncStatusFile, `export const notionSyncStatus = ${JSON.stringify(status)};\n`);
}

async function handleSyncFailure(reason) {
	const allowDevelopmentFallback = process.env.npm_lifecycle_event === 'predev'
		&& process.env.NOTION_ALLOW_LOCAL_FALLBACK === 'true';
	if (allowDevelopmentFallback) {
		try {
			await access(generatedFile);
		} catch {
			await writeGeneratedProjects([]);
		}
		await writeSyncStatus('development-fallback');
		console.warn(`Notion sync unavailable: ${reason}. Using local fallback projects for development only.`);
		return;
	}
	await writeSyncStatus('failed');
	throw new Error(`Notion sync failed; the build must stop to avoid publishing incomplete content. ${reason}`);
}

const headers = token ? {
	Authorization: `Bearer ${token}`,
	'Notion-Version': notionVersion,
	'Content-Type': 'application/json',
} : {};

async function requestNotion(pathname, options = {}) {
	let response;
	try {
		response = await fetch(`${apiBase}${pathname}`, {
			...options,
			headers: { ...headers, ...options.headers },
		});
	} catch (error) {
		throw new Error(`Could not reach the Notion API: ${error.message}`);
	}

	const body = await response.json().catch(() => ({}));
	if (!response.ok) {
		const code = body.code ? ` (${body.code})` : '';
		throw new Error(`Notion API returned HTTP ${response.status}${code}: ${body.message ?? 'No error message returned.'}`);
	}
	return body;
}

function validateSchema(properties) {
	const expected = {
		Name: { type: 'title', required: true },
		Published: { type: 'checkbox', required: true },
		Featured: { type: 'checkbox', required: true },
		Discipline: { type: 'multi_select' },
		'Work Type': { type: 'select' },
		Year: { type: 'number' },
		Client: { type: 'rich_text' },
		Description: { type: 'rich_text' },
		Cover: { type: 'files', required: true },
	};

	for (const [name, expectation] of Object.entries(expected)) {
		const property = properties[name];
		if (!property) {
			if (expectation.required) {
				throw new Error(`Works schema is missing required property "${name}".`);
			}
			console.warn(`Optional Works property "${name}" is missing; it will be left blank.`);
			continue;
		}
		if (property.type !== expectation.type) {
			throw new Error(`Works property "${name}" has type "${property.type}"; expected "${expectation.type}".`);
		}
	}
}

function richTextValue(property) {
	return (property?.rich_text ?? []).map((part) => part.plain_text ?? '').join('').trim();
}

function titleValue(property) {
	return (property?.title ?? []).map((part) => part.plain_text ?? '').join('').trim();
}

function textValue(parts = []) {
	return parts.map((part) => part.plain_text ?? part.text?.content ?? '').join('').trim();
}

function normalizeRichText(parts = []) {
	return parts.map((part) => {
		const annotations = part.annotations ?? {};
		const href = safeHttpUrl(part.href ?? part.text?.link?.url ?? '');
		return {
			text: part.plain_text ?? part.text?.content ?? '',
			...(href ? { href } : {}),
			...(annotations.bold ? { bold: true } : {}),
			...(annotations.italic ? { italic: true } : {}),
			...(annotations.underline ? { underline: true } : {}),
			...(annotations.strikethrough ? { strikethrough: true } : {}),
			...(annotations.code ? { code: true } : {}),
		};
	}).filter((part) => part.text);
}

function safeHttpUrl(value) {
	try {
		const url = new URL(value);
		return ['http:', 'https:'].includes(url.protocol) ? url.href : undefined;
	} catch {
		return undefined;
	}
}

function fileSource(file) {
	if (file?.type === 'file') return file.file?.url;
	if (file?.type === 'external') return file.external?.url;
	return undefined;
}

function extensionFor(contentType, sourceUrl, kind) {
	const mimeExtensions = {
		'image/avif': 'avif',
		'image/gif': 'gif',
		'image/heic': 'heic',
		'image/heif': 'heif',
		'image/jpeg': 'jpg',
		'image/png': 'png',
		'image/svg+xml': 'svg',
		'image/webp': 'webp',
		'video/mp4': 'mp4',
		'video/webm': 'webm',
		'video/ogg': 'ogv',
		'video/quicktime': 'mov',
	};
	if (mimeExtensions[contentType]) return mimeExtensions[contentType];
	const urlExtension = path.extname(new URL(sourceUrl).pathname).slice(1).toLowerCase();
	const imageExtensions = ['avif', 'gif', 'heic', 'heif', 'jpg', 'jpeg', 'png', 'svg', 'webp'];
	const videoExtensions = ['mp4', 'webm', 'ogv', 'mov'];
	return (kind === 'image' ? imageExtensions : videoExtensions).includes(urlExtension)
		? urlExtension
		: undefined;
}

async function cacheNotionFile(pageId, assetKey, file, kind) {
	const sourceUrl = safeHttpUrl(fileSource(file) ?? '');
	if (!sourceUrl) return undefined;

	const response = await fetch(sourceUrl);
	if (!response.ok) throw new Error(`file download returned HTTP ${response.status}`);

	const contentType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
	if (!(kind === 'image' ? contentType.startsWith('image/') : contentType.startsWith('video/'))) {
		throw new Error(`file is not a supported ${kind} (${contentType || 'unknown content type'})`);
	}
	const extension = extensionFor(contentType, sourceUrl, kind);
	if (!extension) throw new Error(`unsupported ${kind} file type "${contentType}"`);

	const directory = path.join(rootDirectory, 'public', 'notion-covers');
	await mkdir(directory, { recursive: true });
	const stablePageId = pageId.replaceAll('-', '');
	const stableAssetKey = assetKey.replace(/[^a-zA-Z0-9-]/g, '-');
	const filename = `${stablePageId}-${stableAssetKey}.${extension}`;
	await writeFile(path.join(directory, filename), Buffer.from(await response.arrayBuffer()));
	return `/notion-covers/${filename}`;
}

async function queryAllPages(dataSourceId) {
	const pages = [];
	let cursor;
	do {
		const result = await requestNotion(`/data_sources/${dataSourceId}/query`, {
			method: 'POST',
			body: JSON.stringify({
				filter: { property: 'Published', checkbox: { equals: true } },
				page_size: 100,
				...(cursor ? { start_cursor: cursor } : {}),
			}),
		});
		pages.push(...(result.results ?? []));
		cursor = result.has_more ? result.next_cursor : undefined;
	} while (cursor);
	return pages;
}

async function retrieveChildren(blockId) {
	const blocks = [];
	let cursor;
	do {
		const query = new URLSearchParams({ page_size: '100' });
		if (cursor) query.set('start_cursor', cursor);
		const result = await requestNotion(`/blocks/${blockId}/children?${query.toString()}`);
		blocks.push(...(result.results ?? []));
		cursor = result.has_more ? result.next_cursor : undefined;
	} while (cursor);
	return blocks;
}

function safeVideoEmbedUrl(rawUrl) {
	const safeUrl = safeHttpUrl(rawUrl);
	if (!safeUrl) return undefined;
	const url = new URL(safeUrl);
	const host = url.hostname.toLowerCase();
	if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) {
		const id = url.searchParams.get('v');
		return id && /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : undefined;
	}
	if (host === 'youtu.be' || host === 'www.youtu.be') {
		const id = url.pathname.split('/').filter(Boolean)[0];
		return id && /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : undefined;
	}
	if (['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(host)) {
		const id = url.pathname.split('/').filter(Boolean).at(-1);
		return id && /^\d+$/.test(id) ? `https://player.vimeo.com/video/${id}` : undefined;
	}
	return undefined;
}

function countCachedPageMedia(blocks) {
	return blocks.reduce((count, block) => {
		if (block.type === 'image') return count + Number(block.image.src.startsWith('/notion-covers/'));
		if (block.type === 'image-row') return count + block.images.filter((image) => image.src.startsWith('/notion-covers/')).length;
		if (block.type === 'video') return count + Number(block.url.startsWith('/notion-covers/'));
		if (block.type === 'columns') return count + block.columns.reduce((columnCount, column) => columnCount + countCachedPageMedia(column.blocks), 0);
		if ('children' in block) return count + countCachedPageMedia(block.children ?? []);
		return count;
	}, 0);
}

async function normalizeImage(pageId, block, key) {
	const image = block.image;
	if (!image) return undefined;
	const file = image[image.type];
	const caption = textValue(image.caption ?? []);
	let src;
	try {
		if (image.type === 'file') {
			src = await cacheNotionFile(pageId, key, image, 'image');
		} else if (image.type === 'external') {
			src = safeHttpUrl(image.external?.url ?? '');
		}
	} catch (error) {
		throw new Error(`Critical image retrieval failed: ${error.message}`);
	}
	if (!src) throw new Error('Critical image retrieval failed: the image has no usable source.');
	return {
		src,
		...(file?.name ? { alt: file.name } : {}),
		...(caption ? { caption } : {}),
		...(image.caption?.length ? { captionRuns: normalizeRichText(image.caption) } : {}),
	};
}

async function normalizePageBlocks(pageId, blocks, warningLabel) {
	const content = [];
	for (const block of blocks) {
		const data = block[block.type] ?? {};
		try {
			switch (block.type) {
				case 'image': {
					const image = await normalizeImage(pageId, block, `block-${block.id}`);
					if (image) content.push({ type: 'image', image });
					break;
				}
				case 'heading_1':
				case 'heading_2':
				case 'heading_3':
				case 'heading_4': {
					const text = textValue(data.rich_text);
					const children = block.has_children
						? await normalizePageBlocks(pageId, await retrieveChildren(block.id), warningLabel)
						: [];
					if (text || children.length) content.push({ type: 'heading', level: Number(block.type.at(-1)), text, children, runs: normalizeRichText(data.rich_text) });
					break;
				}
				case 'paragraph': {
					const text = textValue(data.rich_text);
					const children = block.has_children
						? await normalizePageBlocks(pageId, await retrieveChildren(block.id), warningLabel)
						: [];
					if (text || children.length) content.push({ type: 'paragraph', text, children, runs: normalizeRichText(data.rich_text) });
					break;
				}
				case 'bulleted_list_item':
				case 'numbered_list_item': {
					const text = textValue(data.rich_text);
					const children = block.has_children
						? await normalizePageBlocks(pageId, await retrieveChildren(block.id), warningLabel)
						: [];
					if (text || children.length) content.push({ type: 'list-item', ordered: block.type === 'numbered_list_item', text, children, runs: normalizeRichText(data.rich_text) });
					break;
				}
				case 'to_do': {
					const text = textValue(data.rich_text);
					const children = block.has_children
						? await normalizePageBlocks(pageId, await retrieveChildren(block.id), warningLabel)
						: [];
					content.push({ type: 'to-do', text, checked: data.checked === true, children, runs: normalizeRichText(data.rich_text) });
					break;
				}
				case 'toggle': {
					const text = textValue(data.rich_text);
					const children = block.has_children
						? await normalizePageBlocks(pageId, await retrieveChildren(block.id), warningLabel)
						: [];
					content.push({ type: 'toggle', text, children, runs: normalizeRichText(data.rich_text) });
					break;
				}
				case 'quote': {
					const text = textValue(data.rich_text);
					const children = block.has_children
						? await normalizePageBlocks(pageId, await retrieveChildren(block.id), warningLabel)
						: [];
					if (text || children.length) content.push({ type: 'quote', text, children, runs: normalizeRichText(data.rich_text) });
					break;
				}
				case 'callout': {
					const text = textValue(data.rich_text);
					const icon = data.icon?.type === 'emoji' ? data.icon.emoji : undefined;
					let children = [];
					if (block.has_children) children = await normalizePageBlocks(pageId, await retrieveChildren(block.id), warningLabel);
					if (text || icon || children.length) {
						content.push({ type: 'callout', text, icon, children, runs: normalizeRichText(data.rich_text) });
					}
					break;
				}
				case 'divider': {
					content.push({ type: 'divider' });
					break;
				}
				case 'column_list': {
					const columns = await retrieveChildren(block.id);
					const columnContents = [];
					for (const column of columns) {
						const children = await retrieveChildren(column.id);
						columnContents.push({
							blocks: await normalizePageBlocks(pageId, children, warningLabel),
							...(Number.isFinite(column.column?.width_ratio) ? { widthRatio: column.column.width_ratio } : {}),
						});
					}
					if (columnContents.length > 0) {
						const measuredRatios = columnContents.filter((column) => Number.isFinite(column.widthRatio) && column.widthRatio > 0);
						const measuredTotal = measuredRatios.reduce((sum, column) => sum + column.widthRatio, 0);
						const canUseRatios = measuredRatios.length > 0 && measuredTotal <= 1.001;
						const missingCount = columnContents.length - measuredRatios.length;
						const inferredRatio = canUseRatios && missingCount > 0
							? Math.max(0, 1 - measuredTotal) / missingCount
							: 0;
						const widthRatios = columnContents.map((column) =>
							Number.isFinite(column.widthRatio) && column.widthRatio > 0
								? column.widthRatio / (measuredTotal > 0 ? measuredTotal + inferredRatio * missingCount : 1)
								: inferredRatio,
						);
						content.push({
							type: 'columns',
							columns: canUseRatios
								? columnContents.map((column, index) => ({ ...column, widthRatio: widthRatios[index] }))
								: columnContents.map(({ blocks }) => ({ blocks })),
						});
					}
					break;
				}
				case 'column': {
					content.push(...await normalizePageBlocks(pageId, await retrieveChildren(block.id), warningLabel));
					break;
				}
				case 'video': {
					const rawUrl = fileSource(data);
					if (!rawUrl) throw new Error('Critical video retrieval failed: the block has no usable source.');
					if (data.type === 'file') {
						const url = await cacheNotionFile(pageId, `video-${block.id}`, data, 'video');
						if (!url) throw new Error('Critical video retrieval failed: the Notion file has no usable source.');
						content.push({ type: 'video', url, title: textValue(data.caption ?? []) || 'Project video' });
					} else {
						const url = safeHttpUrl(rawUrl);
						if (!url) throw new Error('Critical video retrieval failed: the external URL is invalid.');
						const embedUrl = safeVideoEmbedUrl(url);
						content.push(embedUrl
							? { type: 'video', url, embedUrl, title: textValue(data.caption ?? []) || 'Project video' }
							: { type: 'link', url, label: textValue(data.caption ?? []) || 'Watch video' });
					}
					break;
				}
				case 'embed': {
					const url = safeHttpUrl(data.url ?? '');
					if (!url) {
						console.warn(`Unsupported Notion embed with an invalid URL in ${warningLabel}; rendering a fallback.`);
						content.push({ type: 'unsupported', blockType: 'embed' });
						break;
					}
					const embedUrl = safeVideoEmbedUrl(url);
					content.push(embedUrl
						? { type: 'video', url, embedUrl, title: 'Embedded video' }
						: { type: 'link', url, label: 'Open embedded content' });
					break;
				}
				case 'code': {
					const text = textValue(data.rich_text);
					content.push({ type: 'code', text, language: data.language });
					break;
				}
				case 'table': {
					const tableRows = await retrieveChildren(block.id);
					const rows = [];
					for (const row of tableRows) {
						if (row.type !== 'table_row') continue;
						rows.push((row.table_row?.cells ?? []).map((cell) => ({
							text: textValue(cell),
							runs: normalizeRichText(cell),
						})));
					}
					content.push({ type: 'table', rows, hasColumnHeader: data.has_column_header, hasRowHeader: data.has_row_header });
					break;
				}
				case 'bookmark':
				case 'link_preview': {
					const url = safeHttpUrl(data.url ?? '');
					if (url) content.push({ type: 'link', url, label: textValue(data.caption ?? []) || url });
					break;
				}
				default: {
					const blockType = block.type === 'unsupported' ? data.block_type ?? block.type : block.type;
					const richText = data.rich_text ?? data.title ?? data.caption ?? [];
					const text = textValue(richText);
					const children = block.has_children
						? await normalizePageBlocks(pageId, await retrieveChildren(block.id), warningLabel)
						: [];
					console.warn(`Unsupported Notion block type "${blockType}" in ${warningLabel}; rendering a fallback and preserving readable child content.`);
					content.push({ type: 'unsupported', blockType, ...(text ? { text, runs: normalizeRichText(richText) } : {}), children });
				}
			}
		} catch (error) {
			throw new Error(`Failed to read ${block.type} block in ${warningLabel}: ${error.message}`);
		}
	}
	return content;
}

async function retrievePageContent(pageId, title) {
	const blocks = await retrieveChildren(pageId);
	return await normalizePageBlocks(pageId, blocks, `"${title}"`);
}

if (!token) {
	await handleSyncFailure('NOTION_API_KEY is missing. Add it to .env.local or the build environment to enable CMS content.');
} else {
	try {
const database = await requestNotion(`/databases/${databaseId}`);
const dataSources = database.data_sources ?? [];
const worksSource = dataSources.find((source) => source.name === 'Works')
	?? (dataSources.length === 1 ? dataSources[0] : undefined);
if (!worksSource) {
	throw new Error('Could not find a Works data source in the Notion database.');
}

const schema = await requestNotion(`/data_sources/${worksSource.id}`);
validateSchema(schema.properties ?? {});

const pages = await queryAllPages(worksSource.id);
const publishedPages = pages.filter((page) => page.properties?.Published?.checkbox === true);
let cachedCovers = 0;
let cachedPageMedia = 0;

const projects = [];
for (const page of publishedPages) {
	const properties = page.properties ?? {};
	const title = titleValue(properties.Name);
	if (!title) throw new Error(`A Published project is missing its Name title (page ${page.id}).`);

	const coverFiles = properties.Cover?.files ?? [];
	if (coverFiles.length === 0) throw new Error(`Published project "${title}" is missing its Cover file.`);
	const coverGallery = [];
	for (const [fileIndex, file] of coverFiles.entries()) {
		let image;
		try {
			image = await cacheNotionFile(page.id, `cover-${fileIndex}`, file, 'image');
		} catch (error) {
			throw new Error(`Critical Cover image retrieval failed for "${title}": ${error.message}`);
		}
		if (!image) throw new Error(`Critical Cover image ${fileIndex + 1} for "${title}" has no usable source.`);
		coverGallery.push(image);
		cachedCovers += 1;
	}

	const discipline = (properties.Discipline?.multi_select ?? [])
		.map((item) => item.name)
		.filter(Boolean);
	const workType = properties['Work Type']?.select?.name || undefined;
	const status = properties.Status?.status?.name ?? properties.Status?.select?.name ?? undefined;
	const year = properties.Year?.number ?? undefined;
	const client = richTextValue(properties.Client) || undefined;
	const description = richTextValue(properties.Description) || undefined;
	const content = await retrievePageContent(page.id, title);
	cachedPageMedia += countCachedPageMedia(content);

	projects.push({
		slug: createProjectSlug(title),
		title,
		discipline,
		workType,
		status,
		year,
		client,
		description,
		cover: coverGallery[0],
		gallery: coverGallery,
		content,
		featured: properties.Featured?.checkbox === true,
	});
}

assertUniqueProjectSlugs(projects);
if (projects.length === 0) {
	throw new Error('The Works data source returned no Published projects; refusing to replace the last valid content set.');
}

await writeGeneratedProjects(projects);
await writeSyncStatus('synced');

const featuredCount = projects.filter((project) => project.featured).length;
console.log(`Notion sync complete: ${projects.length} published project(s), ${featuredCount} featured, ${cachedCovers} Cover image(s) and ${cachedPageMedia} page-content media file(s) cached.`);
if (featuredCount !== 2) {
	const featuredTitles = projects.filter((project) => project.featured).map((project) => project.title);
	console.warn(
		`Featured checkbox mismatch: the homepage layout expects 2 featured projects, but Notion currently marks ${featuredCount}. ` +
		`Featured titles: ${featuredTitles.join(', ') || '(none)'}. No Notion values were changed.`,
	);
}
	} catch (error) {
		await handleSyncFailure(error instanceof Error ? error.message : String(error));
	}
}
