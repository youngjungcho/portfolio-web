export type SectionType = 'about' | 'experience' | 'portfolio' | 'contact';

export interface PortfolioItem {
  id: string;
  title: string;
  section: SectionType;
  order: number;
  visible: boolean;
  tags: string[];
  period: string;
  url: string | null;
}

export type NotionBlockType =
  | 'paragraph'
  | 'heading_1'
  | 'heading_2'
  | 'heading_3'
  | 'bulleted_list_item'
  | 'numbered_list_item'
  | 'image'
  | 'video'
  | 'divider'
  | 'quote';

export interface RichText {
  plain_text: string;
  href: string | null;
  annotations: {
    bold: boolean;
    italic: boolean;
    code: boolean;
    strikethrough: boolean;
  };
}

export interface NotionBlock {
  id: string;
  type: NotionBlockType;
  richText: RichText[];
  imageUrl?: string;
  videoUrl?: string;
}
