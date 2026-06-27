# Notion CMS 기반 포트폴리오 웹사이트 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Notion을 CMS로 활용하여 자기소개·경력·포트폴리오·연락하기 4개 섹션으로 구성된 반응형 포트폴리오 웹사이트를 구축한다.

**Architecture:** Next.js 15 App Router의 서버 컴포넌트에서 Notion API를 직접 호출하여 SSR로 렌더링한다. `unstable_cache`로 API 응답을 캐싱하고, 포트폴리오 상세는 `/portfolio/[id]` 동적 라우트로 분리한다. Notion API 키는 서버 환경 변수로만 관리하며 클라이언트에 노출되지 않는다.

**Tech Stack:** Next.js 15 (App Router), TypeScript, `@notionhq/client`, Tailwind CSS v4, shadcn/ui, Lucide React

## Global Constraints

- Next.js 버전: 15 (현재 프로젝트는 16.2.9 — `node_modules/next/dist/docs/` 먼저 확인할 것)
- TypeScript strict mode 유지
- `NOTION_API_KEY`, `NOTION_DATABASE_ID` 는 서버 환경 변수 전용 — `NEXT_PUBLIC_` 접두사 금지
- 모든 className 병합은 `cn()` (`src/lib/utils.ts`) 사용
- 새 shadcn 컴포넌트 추가: `npx shadcn add <component>`
- 캐시 revalidate 주기: 60초
- 반응형 기준: 모바일 320px~, 태블릿 768px~, 데스크탑 1280px~

---

## 파일 구조 (생성/수정 대상)

```
.env.local                                        # NOTION_API_KEY, NOTION_DATABASE_ID 추가
src/
  lib/
    notion.ts                                     # Notion 클라이언트 싱글톤 + fetch 함수
    notion-types.ts                               # Notion 응답 타입 정의
  app/
    (portfolio)/                                  # 포트폴리오 전용 레이아웃 그룹
      layout.tsx                                  # PortfolioNav + Footer 레이아웃
      page.tsx                                    # 메인 페이지 (4개 섹션 조합)
      portfolio/
        [id]/
          page.tsx                                # 포트폴리오 상세
  components/
    portfolio/
      nav.tsx                                     # 상단 네비게이션 (섹션 앵커 링크)
      about-section.tsx                           # 자기소개 섹션
      experience-section.tsx                      # 경력 섹션
      portfolio-section.tsx                       # 포트폴리오 카드 목록 섹션
      portfolio-card.tsx                          # 포트폴리오 카드 단일 컴포넌트
      contact-section.tsx                         # 연락하기 섹션
      notion-block-renderer.tsx                   # Notion 블록 → JSX 렌더러
```

---

## Task 1: 환경 설정 및 Notion 클라이언트 구성

**Files:**
- Modify: `.env.local` (없으면 생성)
- Create: `src/lib/notion-types.ts`
- Create: `src/lib/notion.ts`

**Interfaces:**
- Produces:
  - `notionClient`: `Client` (싱글톤)
  - `getPortfolioItems(section?: SectionType): Promise<PortfolioItem[]>`
  - `getPortfolioDetail(pageId: string): Promise<NotionBlock[]>`
  - `PortfolioItem`, `NotionBlock`, `SectionType` 타입

- [ ] **Step 1: `@notionhq/client` 패키지 설치**

```bash
npm install @notionhq/client
```

Expected: `package.json`의 `dependencies`에 `@notionhq/client` 추가됨

- [ ] **Step 2: 환경 변수 추가**

`.env.local`에 아래 두 줄 추가 (실제 값은 Notion Integration에서 발급):

```
NOTION_API_KEY=secret_xxxxxxxxxxxxxxxxxxxxxxxxxxxx
NOTION_DATABASE_ID=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

- [ ] **Step 3: 타입 파일 작성**

`src/lib/notion-types.ts` 를 아래 내용으로 생성:

```typescript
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
```

- [ ] **Step 4: Notion 클라이언트 및 fetch 함수 작성**

`src/lib/notion.ts` 를 아래 내용으로 생성:

```typescript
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

  const filter = section
    ? { property: 'Section', select: { equals: section } }
    : undefined;

  const response = await notionClient.databases.query({
    database_id: databaseId,
    filter: filter as any,
    sorts: [{ property: 'Order', direction: 'ascending' }],
  });

  return response.results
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
```

- [ ] **Step 5: TypeScript 오류 확인**

```bash
npx tsc --noEmit
```

Expected: 오류 없음

- [ ] **Step 6: 커밋**

```bash
git add .env.local src/lib/notion-types.ts src/lib/notion.ts package.json package-lock.json
git commit -m "feat: Notion 클라이언트 및 타입 설정"
```

---

## Task 2: Notion 블록 렌더러 컴포넌트

**Files:**
- Create: `src/components/portfolio/notion-block-renderer.tsx`

**Interfaces:**
- Consumes: `NotionBlock`, `RichText` from `@/lib/notion-types`
- Produces: `<NotionBlockRenderer blocks={NotionBlock[]} />` — 서버 컴포넌트

- [ ] **Step 1: 컴포넌트 파일 생성**

`src/components/portfolio/notion-block-renderer.tsx`:

```typescript
import type { NotionBlock, RichText } from '@/lib/notion-types';
import { cn } from '@/lib/utils';

function RichTextSpan({ rt }: { rt: RichText }) {
  const cls = cn(
    rt.annotations.bold && 'font-bold',
    rt.annotations.italic && 'italic',
    rt.annotations.strikethrough && 'line-through',
    rt.annotations.code && 'font-mono bg-muted px-1 rounded text-sm'
  );

  if (rt.href) {
    return (
      <a href={rt.href} className={cn(cls, 'underline text-primary')} target="_blank" rel="noopener noreferrer">
        {rt.plain_text}
      </a>
    );
  }

  return cls ? <span className={cls}>{rt.plain_text}</span> : <>{rt.plain_text}</>;
}

function RichTextContent({ richText }: { richText: RichText[] }) {
  return <>{richText.map((rt, i) => <RichTextSpan key={i} rt={rt} />)}</>;
}

function NotionBlock({ block }: { block: NotionBlock }) {
  switch (block.type) {
    case 'heading_1':
      return <h1 className="text-3xl font-bold mt-8 mb-4"><RichTextContent richText={block.richText} /></h1>;
    case 'heading_2':
      return <h2 className="text-2xl font-semibold mt-6 mb-3"><RichTextContent richText={block.richText} /></h2>;
    case 'heading_3':
      return <h3 className="text-xl font-medium mt-4 mb-2"><RichTextContent richText={block.richText} /></h3>;
    case 'paragraph':
      return (
        <p className="text-base leading-relaxed mb-4 text-foreground/80">
          <RichTextContent richText={block.richText} />
        </p>
      );
    case 'bulleted_list_item':
      return (
        <li className="ml-4 list-disc text-foreground/80">
          <RichTextContent richText={block.richText} />
        </li>
      );
    case 'numbered_list_item':
      return (
        <li className="ml-4 list-decimal text-foreground/80">
          <RichTextContent richText={block.richText} />
        </li>
      );
    case 'quote':
      return (
        <blockquote className="border-l-4 border-primary pl-4 italic text-foreground/70 my-4">
          <RichTextContent richText={block.richText} />
        </blockquote>
      );
    case 'divider':
      return <hr className="my-8 border-border" />;
    case 'image':
      return block.imageUrl ? (
        <figure className="my-6">
          <img
            src={block.imageUrl}
            alt={block.richText?.[0]?.plain_text ?? '이미지'}
            className="w-full rounded-lg object-cover"
          />
          {block.richText?.[0]?.plain_text && (
            <figcaption className="text-sm text-center text-muted-foreground mt-2">
              {block.richText[0].plain_text}
            </figcaption>
          )}
        </figure>
      ) : null;
    case 'video':
      return block.videoUrl ? (
        <div className="my-6 aspect-video">
          <video controls className="w-full rounded-lg" src={block.videoUrl} />
        </div>
      ) : null;
    default:
      return null;
  }
}

export default function NotionBlockRenderer({ blocks }: { blocks: NotionBlock[] }) {
  return (
    <div className="prose-custom max-w-none">
      {blocks.map((block) => (
        <NotionBlock key={block.id} block={block} />
      ))}
    </div>
  );
}
```

- [ ] **Step 2: TypeScript 확인**

```bash
npx tsc --noEmit
```

Expected: 오류 없음

- [ ] **Step 3: 커밋**

```bash
git add src/components/portfolio/notion-block-renderer.tsx
git commit -m "feat: Notion 블록 렌더러 컴포넌트"
```

---

## Task 3: 포트폴리오 레이아웃 그룹 및 네비게이션

**Files:**
- Create: `src/app/(portfolio)/layout.tsx`
- Create: `src/components/portfolio/nav.tsx`

**Interfaces:**
- Produces: `(portfolio)` 레이아웃 그룹 — 기존 `(dashboard)` 레이아웃과 독립적으로 동작

- [ ] **Step 1: 네비게이션 컴포넌트 생성**

`src/components/portfolio/nav.tsx`:

```typescript
import Link from 'next/link';
import { cn } from '@/lib/utils';

const NAV_LINKS = [
  { href: '#about', label: '소개' },
  { href: '#experience', label: '경력' },
  { href: '#portfolio', label: '포트폴리오' },
  { href: '#contact', label: '연락하기' },
];

export default function PortfolioNav() {
  return (
    <header className="fixed top-0 left-0 right-0 z-50 bg-background/80 backdrop-blur-sm border-b border-border">
      <nav className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
        <Link href="/" className="font-bold text-lg tracking-tight">
          Portfolio
        </Link>
        <ul className="hidden sm:flex items-center gap-6">
          {NAV_LINKS.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                className={cn(
                  'text-sm font-medium text-muted-foreground',
                  'hover:text-foreground transition-colors'
                )}
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
```

- [ ] **Step 2: 레이아웃 파일 생성**

`src/app/(portfolio)/layout.tsx`:

```typescript
import type { ReactNode } from 'react';
import PortfolioNav from '@/components/portfolio/nav';

export default function PortfolioLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PortfolioNav />
      <main className="pt-16">{children}</main>
    </>
  );
}
```

- [ ] **Step 3: TypeScript 확인**

```bash
npx tsc --noEmit
```

Expected: 오류 없음

- [ ] **Step 4: 커밋**

```bash
git add src/app/(portfolio)/layout.tsx src/components/portfolio/nav.tsx
git commit -m "feat: 포트폴리오 레이아웃 그룹 및 네비게이션"
```

---

## Task 4: 자기소개 섹션 (About)

**Files:**
- Create: `src/components/portfolio/about-section.tsx`

**Interfaces:**
- Consumes: `PortfolioItem[]` (section === 'about')
- Produces: `<AboutSection items={PortfolioItem[]} />`

- [ ] **Step 1: about-section 컴포넌트 생성**

`src/components/portfolio/about-section.tsx`:

```typescript
import type { PortfolioItem } from '@/lib/notion-types';
import { Badge } from '@/components/ui/badge';

export default function AboutSection({ items }: { items: PortfolioItem[] }) {
  const item = items[0];
  if (!item) return null;

  return (
    <section id="about" className="min-h-screen flex items-center py-24 px-4">
      <div className="max-w-5xl mx-auto w-full">
        <div className="grid md:grid-cols-2 gap-12 items-center">
          <div className="space-y-6">
            <div className="space-y-2">
              <p className="text-primary font-medium">안녕하세요,</p>
              <h1 className="text-4xl sm:text-5xl font-bold tracking-tight">
                {item.title}
              </h1>
              {item.period && (
                <p className="text-xl text-muted-foreground">{item.period}</p>
              )}
            </div>
            {item.tags.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {item.tags.map((tag) => (
                  <Badge key={tag} variant="secondary">{tag}</Badge>
                ))}
              </div>
            )}
            {item.url && (
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 text-primary underline underline-offset-4 text-sm"
              >
                GitHub / 포트폴리오 링크
              </a>
            )}
          </div>
          <div className="hidden md:flex justify-center">
            <div className="w-64 h-64 rounded-full bg-muted flex items-center justify-center text-6xl">
              👤
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
```

- [ ] **Step 2: TypeScript 확인**

```bash
npx tsc --noEmit
```

Expected: 오류 없음

- [ ] **Step 3: 커밋**

```bash
git add src/components/portfolio/about-section.tsx
git commit -m "feat: 자기소개 섹션 컴포넌트"
```

---

## Task 5: 경력 섹션 (Experience)

**Files:**
- Create: `src/components/portfolio/experience-section.tsx`

**Interfaces:**
- Consumes: `PortfolioItem[]` (section === 'experience')
- Produces: `<ExperienceSection items={PortfolioItem[]} />`

- [ ] **Step 1: experience-section 컴포넌트 생성**

`src/components/portfolio/experience-section.tsx`:

```typescript
import type { PortfolioItem } from '@/lib/notion-types';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';

export default function ExperienceSection({ items }: { items: PortfolioItem[] }) {
  return (
    <section id="experience" className="py-24 px-4 bg-muted/30">
      <div className="max-w-5xl mx-auto">
        <h2 className="text-3xl font-bold mb-12 text-center">경력</h2>
        <div className="space-y-6">
          {items.map((item) => (
            <Card key={item.id} className="overflow-hidden">
              <CardContent className="p-6">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="space-y-2">
                    <h3 className="text-xl font-semibold">{item.title}</h3>
                    {item.period && (
                      <p className="text-sm text-muted-foreground">{item.period}</p>
                    )}
                    {item.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {item.tags.map((tag) => (
                          <Badge key={tag} variant="outline" className="text-xs">
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                  {item.url && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm text-primary underline underline-offset-4 shrink-0"
                    >
                      링크
                    </a>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </section>
  );
}
```

- [ ] **Step 2: TypeScript 확인**

```bash
npx tsc --noEmit
```

Expected: 오류 없음

- [ ] **Step 3: 커밋**

```bash
git add src/components/portfolio/experience-section.tsx
git commit -m "feat: 경력 섹션 컴포넌트"
```

---

## Task 6: 포트폴리오 카드 및 목록 섹션

**Files:**
- Create: `src/components/portfolio/portfolio-card.tsx`
- Create: `src/components/portfolio/portfolio-section.tsx`

**Interfaces:**
- Consumes: `PortfolioItem[]` (section === 'portfolio')
- Produces:
  - `<PortfolioCard item={PortfolioItem} />` — `/portfolio/[id]`로 링크
  - `<PortfolioSection items={PortfolioItem[]} />`

- [ ] **Step 1: portfolio-card 컴포넌트 생성**

`src/components/portfolio/portfolio-card.tsx`:

```typescript
import Link from 'next/link';
import type { PortfolioItem } from '@/lib/notion-types';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ArrowRight } from 'lucide-react';

export default function PortfolioCard({ item }: { item: PortfolioItem }) {
  return (
    <Link href={`/portfolio/${item.id}`} className="block group">
      <Card className="h-full transition-shadow group-hover:shadow-md">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center justify-between gap-2">
            <span className="text-lg">{item.title}</span>
            <ArrowRight className="w-4 h-4 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
          </CardTitle>
          {item.period && (
            <p className="text-sm text-muted-foreground">{item.period}</p>
          )}
        </CardHeader>
        <CardContent>
          {item.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {item.tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="text-xs">
                  {tag}
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </Link>
  );
}
```

- [ ] **Step 2: portfolio-section 컴포넌트 생성**

`src/components/portfolio/portfolio-section.tsx`:

```typescript
import type { PortfolioItem } from '@/lib/notion-types';
import PortfolioCard from './portfolio-card';

export default function PortfolioSection({ items }: { items: PortfolioItem[] }) {
  return (
    <section id="portfolio" className="py-24 px-4">
      <div className="max-w-5xl mx-auto">
        <h2 className="text-3xl font-bold mb-12 text-center">포트폴리오</h2>
        {items.length === 0 ? (
          <p className="text-center text-muted-foreground">등록된 포트폴리오가 없습니다.</p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {items.map((item) => (
              <PortfolioCard key={item.id} item={item} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
```

- [ ] **Step 3: TypeScript 확인**

```bash
npx tsc --noEmit
```

Expected: 오류 없음

- [ ] **Step 4: 커밋**

```bash
git add src/components/portfolio/portfolio-card.tsx src/components/portfolio/portfolio-section.tsx
git commit -m "feat: 포트폴리오 카드 및 목록 섹션 컴포넌트"
```

---

## Task 7: 연락하기 섹션 (Contact)

**Files:**
- Create: `src/components/portfolio/contact-section.tsx`

**Interfaces:**
- Consumes: `PortfolioItem[]` (section === 'contact')
- Produces: `<ContactSection items={PortfolioItem[]} />`

- [ ] **Step 1: contact-section 컴포넌트 생성**

`src/components/portfolio/contact-section.tsx`:

```typescript
import type { PortfolioItem } from '@/lib/notion-types';
import { Button } from '@/components/ui/button';
import { Mail, Github, Linkedin, ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';

const ICON_MAP: Record<string, React.ReactNode> = {
  github: <Github className="w-5 h-5" />,
  linkedin: <Linkedin className="w-5 h-5" />,
  email: <Mail className="w-5 h-5" />,
};

function resolveIcon(title: string) {
  const lower = title.toLowerCase();
  if (lower.includes('github')) return ICON_MAP.github;
  if (lower.includes('linkedin')) return ICON_MAP.linkedin;
  if (lower.includes('email') || lower.includes('메일')) return ICON_MAP.email;
  return <ExternalLink className="w-5 h-5" />;
}

function resolveHref(item: PortfolioItem) {
  if (item.url) return item.url;
  if (item.title.toLowerCase().includes('email') || item.title.toLowerCase().includes('메일')) {
    return `mailto:${item.period}`;
  }
  return '#';
}

export default function ContactSection({ items }: { items: PortfolioItem[] }) {
  return (
    <section id="contact" className="py-24 px-4 bg-muted/30">
      <div className="max-w-5xl mx-auto text-center">
        <h2 className="text-3xl font-bold mb-4">연락하기</h2>
        <p className="text-muted-foreground mb-10">
          프로젝트 협업이나 채용 관련 문의는 아래로 연락해 주세요.
        </p>
        <div className="flex flex-wrap justify-center gap-4">
          {items.map((item) => (
            <a
              key={item.id}
              href={resolveHref(item)}
              target={item.url ? '_blank' : undefined}
              rel={item.url ? 'noopener noreferrer' : undefined}
            >
              <Button variant="outline" className="gap-2">
                {resolveIcon(item.title)}
                {item.title}
              </Button>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}
```

- [ ] **Step 2: TypeScript 확인**

```bash
npx tsc --noEmit
```

Expected: 오류 없음

- [ ] **Step 3: 커밋**

```bash
git add src/components/portfolio/contact-section.tsx
git commit -m "feat: 연락하기 섹션 컴포넌트"
```

---

## Task 8: 메인 페이지 조합

**Files:**
- Create: `src/app/(portfolio)/page.tsx`

**Interfaces:**
- Consumes: `getPortfolioItems` from `@/lib/notion`
- Consumes: `AboutSection`, `ExperienceSection`, `PortfolioSection`, `ContactSection`
- Produces: 단일 페이지에 4개 섹션을 순서대로 렌더링하는 서버 컴포넌트

- [ ] **Step 1: 메인 페이지 생성**

`src/app/(portfolio)/page.tsx`:

```typescript
import { getPortfolioItems } from '@/lib/notion';
import AboutSection from '@/components/portfolio/about-section';
import ExperienceSection from '@/components/portfolio/experience-section';
import PortfolioSection from '@/components/portfolio/portfolio-section';
import ContactSection from '@/components/portfolio/contact-section';

export default async function PortfolioPage() {
  const [aboutItems, experienceItems, portfolioItems, contactItems] = await Promise.all([
    getPortfolioItems('about'),
    getPortfolioItems('experience'),
    getPortfolioItems('portfolio'),
    getPortfolioItems('contact'),
  ]);

  return (
    <>
      <AboutSection items={aboutItems} />
      <ExperienceSection items={experienceItems} />
      <PortfolioSection items={portfolioItems} />
      <ContactSection items={contactItems} />
    </>
  );
}
```

- [ ] **Step 2: 개발 서버로 렌더링 확인**

```bash
npm run dev
```

브라우저에서 `http://localhost:3000` 접속 → 4개 섹션이 순서대로 렌더링되는지 확인.  
Notion API 키가 없으면 빈 배열이 반환되어 빈 섹션이 보임 (정상).

- [ ] **Step 3: 커밋**

```bash
git add src/app/(portfolio)/page.tsx
git commit -m "feat: 포트폴리오 메인 페이지 — 4개 섹션 조합"
```

---

## Task 9: 포트폴리오 상세 페이지

**Files:**
- Create: `src/app/(portfolio)/portfolio/[id]/page.tsx`

**Interfaces:**
- Consumes: `getPortfolioDetail(pageId: string): Promise<NotionBlock[]>` from `@/lib/notion`
- Consumes: `<NotionBlockRenderer blocks={NotionBlock[]} />`
- Produces: `/portfolio/[id]` 서버 컴포넌트 페이지

- [ ] **Step 1: 상세 페이지 생성**

`src/app/(portfolio)/portfolio/[id]/page.tsx`:

```typescript
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { getPortfolioDetail, getPortfolioItems } from '@/lib/notion';
import NotionBlockRenderer from '@/components/portfolio/notion-block-renderer';
import { Button } from '@/components/ui/button';
import { ArrowLeft } from 'lucide-react';

interface Props {
  params: Promise<{ id: string }>;
}

export default async function PortfolioDetailPage({ params }: Props) {
  const { id } = await params;

  const [blocks, allItems] = await Promise.all([
    getPortfolioDetail(id),
    getPortfolioItems('portfolio'),
  ]);

  const item = allItems.find((i) => i.id === id);
  if (!item) notFound();

  return (
    <div className="max-w-3xl mx-auto px-4 py-16">
      <Link href="/#portfolio">
        <Button variant="ghost" className="mb-8 gap-2 -ml-2">
          <ArrowLeft className="w-4 h-4" />
          포트폴리오 목록으로
        </Button>
      </Link>

      <header className="mb-10 space-y-2">
        <h1 className="text-4xl font-bold">{item.title}</h1>
        {item.period && <p className="text-muted-foreground">{item.period}</p>}
        {item.tags.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-2">
            {item.tags.map((tag) => (
              <span
                key={tag}
                className="px-2 py-0.5 rounded-full bg-muted text-xs font-medium"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </header>

      <NotionBlockRenderer blocks={blocks} />
    </div>
  );
}
```

- [ ] **Step 2: 렌더링 확인**

```bash
npm run dev
```

포트폴리오 카드 클릭 → `/portfolio/[id]` 페이지에서 Notion 블록이 렌더링되는지 확인.  
Notion DB에 실제 데이터가 있어야 내용이 보임.

- [ ] **Step 3: TypeScript 확인**

```bash
npx tsc --noEmit
```

Expected: 오류 없음

- [ ] **Step 4: 커밋**

```bash
git add src/app/(portfolio)/portfolio/[id]/page.tsx
git commit -m "feat: 포트폴리오 상세 페이지 (Notion 블록 렌더링)"
```

---

## Task 10: 빌드 검증 및 최종 점검

**Files:**
- 수정 없음 (빌드 오류 발생 시 해당 파일 수정)

- [ ] **Step 1: 프로덕션 빌드 확인**

```bash
npm run build
```

Expected: 오류 없이 빌드 완료. `✓ Compiled successfully` 출력.

- [ ] **Step 2: 린트 확인**

```bash
npm run lint
```

Expected: 오류 없음

- [ ] **Step 3: 반응형 확인 (브라우저 DevTools)**

개발 서버(`npm run dev`) 실행 후 브라우저 DevTools에서 아래 너비로 레이아웃 확인:
- 320px: 텍스트 깨짐 없음, 버튼 클릭 가능
- 768px: 2열 그리드 적용 여부 확인
- 1280px: 전체 레이아웃 정렬 확인

- [ ] **Step 4: 최종 커밋**

```bash
git add -A
git commit -m "chore: Notion CMS 포트폴리오 MVP 완성"
```

---

## Notion 데이터베이스 설정 가이드

> 구현 시작 전 아래 순서로 Notion을 설정해야 API가 실제 데이터를 반환합니다.

1. **Notion Integration 생성**: [notion.so/profile/integrations](https://www.notion.so/profile/integrations) → "새 통합" → API 키 복사 → `.env.local`의 `NOTION_API_KEY`에 입력
2. **데이터베이스 생성**: Notion에서 새 페이지 → `/database` → 전체 페이지 데이터베이스
3. **필드 추가**: `Section`(선택), `Order`(숫자), `Visible`(체크박스), `Tags`(다중 선택), `Period`(텍스트), `URL`(URL)
4. **Integration 연결**: 데이터베이스 페이지 우상단 `...` → 연결 → 생성한 Integration 선택
5. **데이터베이스 ID 복사**: URL에서 `https://www.notion.so/{workspace}/{DATABASE_ID}?v=...` 형태의 ID 복사 → `.env.local`의 `NOTION_DATABASE_ID`에 입력
6. **데이터 입력**: `Section`을 `about`/`experience`/`portfolio`/`contact`로 설정, `Visible` 체크박스 활성화
