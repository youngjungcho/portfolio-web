import { Client } from '@notionhq/client';
import { unstable_cache } from 'next/cache';
import type { PortfolioItem, NotionBlock, SectionType, NotionBlockType, RichText } from './notion-types';

const notionClient = new Client({ auth: process.env.NOTION_API_KEY });

function extractRichText(richTextArr: any[]): RichText[] {
  return (richTextArr ?? []).map((rt) => ({
    plain_text: rt.plain_text ?? '',
    href: rt.href ?? null,
    annotations: {
      bold: rt.annotations?.bold ?? false,
      italic: rt.annotations?.italic ?? false,
      code: rt.annotations?.code ?? false,
      strikethrough: rt.annotations?.strikethrough ?? false,
    },
  }));
}

async function _getPortfolioItems(section?: SectionType): Promise<PortfolioItem[]> {
  const databaseId = process.env.NOTION_DATABASE_ID!;

  const response = await notionClient.search({
    filter: { property: 'object', value: 'page' },
    sort: { direction: 'ascending', timestamp: 'last_edited_time' },
  });

  const pages = response.results.filter(
    (page: any) => page.parent?.database_id?.replace(/-/g, '') === databaseId.replace(/-/g, '')
  );

  const items: PortfolioItem[] = pages
    .filter((page: any) => page.properties?.Visible?.checkbox === true)
    .map((page: any) => ({
      id: page.id,
      title: page.properties?.Title?.title?.[0]?.plain_text ?? '',
      section: (page.properties?.Section?.select?.name ?? 'about') as SectionType,
      order: page.properties?.Order?.number ?? 0,
      visible: page.properties?.Visible?.checkbox ?? false,
      tags: (page.properties?.Tags?.multi_select ?? []).map((t: any) => t.name as string),
      period: page.properties?.Period?.rich_text?.[0]?.plain_text ?? '',
      url: page.properties?.URL?.url ?? null,
    }));

  const filtered = section ? items.filter((i) => i.section === section) : items;
  return filtered.sort((a, b) => a.order - b.order);
}

async function _getPortfolioDetail(pageId: string): Promise<NotionBlock[]> {
  const response = await notionClient.blocks.children.list({ block_id: pageId });

  return response.results
    .filter((block: any) => !block.type?.startsWith('unsupported'))
    .map((block: any) => {
      const type = block.type as NotionBlockType;
      const content = block[type];
      const base: NotionBlock = {
        id: block.id,
        type,
        richText: extractRichText(content?.rich_text),
      };

      if (type === 'image') {
        base.imageUrl = content?.file?.url ?? content?.external?.url ?? undefined;
      }
      if (type === 'video') {
        base.videoUrl = content?.file?.url ?? content?.external?.url ?? undefined;
      }

      return base;
    });
}

export const getPortfolioItems = unstable_cache(
  _getPortfolioItems,
  ['portfolio-items'],
  { revalidate: 60 }
);

export const getPortfolioDetail = unstable_cache(
  _getPortfolioDetail,
  ['portfolio-detail'],
  { revalidate: 60 }
);
