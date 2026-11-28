import { projects as generatedProjects } from '../../.astro/notion-projects.generated';
import { notionSyncStatus } from '../../.astro/notion-sync-status.generated';
import { projects as localProjects } from '../data/projects';
import { assertUniqueProjectSlugs, createProjectSlug } from './project-slug.mjs';
import type { Project } from './project-types';

const localFallback: Project[] = localProjects.map((project) => ({
	slug: createProjectSlug(project.title),
	title: project.title,
	discipline: [project.category],
	featured: project.featured,
	gallery: [],
}));

const useDevelopmentFallback = import.meta.env.DEV && notionSyncStatus === 'development-fallback';
if (!useDevelopmentFallback && notionSyncStatus !== 'synced') {
	throw new Error(`Notion content is not ready for this build (sync status: ${notionSyncStatus}).`);
}

const selectedProjects = useDevelopmentFallback ? localFallback : generatedProjects as Project[];
if (!useDevelopmentFallback && selectedProjects.length === 0) {
	throw new Error('Notion sync produced no projects. Refusing to build an empty portfolio.');
}

export const projects = assertUniqueProjectSlugs(selectedProjects);
