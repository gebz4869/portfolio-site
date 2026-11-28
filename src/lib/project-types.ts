export type ProjectImage = {
	src: string;
	alt?: string;
	caption?: string;
	captionRuns?: ProjectTextRun[];
};

export type ProjectTextRun = {
	text: string;
	href?: string;
	bold?: boolean;
	italic?: boolean;
	underline?: boolean;
	strikethrough?: boolean;
	code?: boolean;
};

export type ProjectColumn = {
	blocks: ProjectContentBlock[];
	widthRatio?: number;
};

export type ProjectTableCell = {
	text: string;
	runs?: ProjectTextRun[];
};

export type ProjectContentBlock =
	| { type: 'image'; image: ProjectImage }
	| { type: 'image-row'; images: ProjectImage[] }
	| { type: 'columns'; columns: ProjectColumn[] }
	| { type: 'heading'; level: 1 | 2 | 3 | 4; text: string; children?: ProjectContentBlock[]; runs?: ProjectTextRun[] }
	| { type: 'paragraph'; text: string; children?: ProjectContentBlock[]; runs?: ProjectTextRun[] }
	| { type: 'quote'; text: string; children?: ProjectContentBlock[]; runs?: ProjectTextRun[] }
	| { type: 'callout'; text: string; icon?: string; children?: ProjectContentBlock[]; runs?: ProjectTextRun[] }
	| { type: 'list-item'; text: string; ordered: boolean; children?: ProjectContentBlock[]; runs?: ProjectTextRun[] }
	| { type: 'to-do'; text: string; checked: boolean; children?: ProjectContentBlock[]; runs?: ProjectTextRun[] }
	| { type: 'toggle'; text: string; children?: ProjectContentBlock[]; runs?: ProjectTextRun[] }
	| { type: 'code'; text: string; language?: string; runs?: ProjectTextRun[] }
	| { type: 'table'; rows: ProjectTableCell[][]; hasColumnHeader?: boolean; hasRowHeader?: boolean }
	| { type: 'divider' }
	| { type: 'video'; url: string; embedUrl?: string; title?: string }
	| { type: 'link'; url: string; label: string }
	| { type: 'unsupported'; blockType: string; text?: string; children?: ProjectContentBlock[]; runs?: ProjectTextRun[] };

export type Project = {
	slug: string;
	title: string;
	discipline: string[];
	workType?: string;
	status?: string;
	year?: number;
	client?: string;
	description?: string;
	cover?: string;
	gallery?: string[];
	content?: ProjectContentBlock[];
	featured: boolean;
};
