export type ProjectImage = {
	src: string;
	alt?: string;
	caption?: string;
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

export type ProjectContentBlock =
	| { type: 'image'; image: ProjectImage }
	| { type: 'image-row'; images: ProjectImage[] }
	| { type: 'columns'; columns: ProjectContentBlock[][] }
	| { type: 'heading'; level: 1 | 2 | 3 | 4; text: string; runs?: ProjectTextRun[] }
	| { type: 'paragraph'; text: string; runs?: ProjectTextRun[] }
	| { type: 'quote'; text: string; runs?: ProjectTextRun[] }
	| { type: 'callout'; text: string; icon?: string; children?: ProjectContentBlock[]; runs?: ProjectTextRun[] }
	| { type: 'list-item'; text: string; ordered: boolean; runs?: ProjectTextRun[] }
	| { type: 'divider' }
	| { type: 'video'; url: string; embedUrl?: string; title?: string }
	| { type: 'link'; url: string; label: string };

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
