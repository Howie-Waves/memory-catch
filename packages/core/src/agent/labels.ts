import type { ItemKind } from '@memory-catch/contract';

const KIND_ZH: Record<ItemKind, string> = {
  paper: '论文',
  article: '文章',
  docs: '文档',
  repo: '代码仓库',
  video: '视频',
  discussion: '讨论',
  news: '新闻',
  product: '产品',
  reference: '参考资料',
  other: '其他',
};

export function kindLabel(kind: ItemKind | null): string {
  return kind ? KIND_ZH[kind] : '未分类';
}
