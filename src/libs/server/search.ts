import { Prisma } from '@prisma/client';
import client from '@libs/server/client';
import { boardCategories, type BoardFilters } from '@libs/search';

const productPageSize = 6;
const boardPageSize = 7;

const boardCardInclude = {
  user: { select: { name: true } },
  images: { orderBy: { id: 'asc' }, select: { image: true, status: true } },
  boardTag: { select: { hashtag: true } }
} satisfies Prisma.BoardInclude;

type RankedRow = { id: number; createdAt: Date; rank: number };
type ProductCursor = RankedRow & { fallback: boolean };
type BoardSearchRow = { id: number | null; total: number };

export function decodeProductCursor(
  value: string,
  search: string
): ProductCursor | null {
  if (value.length > 2048 || !/^[\w-]+$/.test(value)) return null;
  try {
    const parts: unknown = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8')
    );
    if (!Array.isArray(parts) || parts.length !== 5) return null;
    const [query, rank, timestamp, id, fallback] = parts;
    if (
      query !== search ||
      !Number.isInteger(rank) ||
      rank < 1 ||
      rank > 6 ||
      typeof timestamp !== 'string' ||
      !Number.isInteger(id) ||
      id < 1 ||
      id > 2_147_483_647 ||
      typeof fallback !== 'boolean' ||
      fallback !== (rank === 6)
    )
      return null;
    const createdAt = new Date(timestamp);
    if (createdAt.toISOString() !== timestamp) return null;
    return { rank, createdAt, id, fallback };
  } catch {
    return null;
  }
}

function rankedSearch(
  search: string,
  source: Prisma.Sql,
  board: boolean,
  fallback: boolean | null
) {
  return Prisma.sql`
    WITH input AS (
      SELECT lower(normalize(${search}::text)) AS query
    ), terms AS (
      SELECT starts_with(term, '#') AS tagged,
             CASE WHEN starts_with(term, '#') THEN substr(term, 2) ELSE term END AS word
      FROM input, unnest(string_to_array(input.query, ' ')) AS token(term)
    ), documents AS (
      SELECT id, "createdAt",
        lower(btrim(regexp_replace(normalize(title), '[[:space:]]+', ' ', 'g'))) AS title,
        lower(btrim(regexp_replace(normalize(body), '[[:space:]]+', ' ', 'g'))) AS body,
        ARRAY(
          SELECT lower(btrim(regexp_replace(normalize(tag), '[[:space:]]+', ' ', 'g')))
          FROM unnest(string_to_array(tags, ',')) AS item(tag)
        ) AS tags
      FROM (${source}) AS records
    ), matches AS (
      SELECT id, "createdAt",
        CASE WHEN title = input.query THEN 1
             WHEN strpos(title, input.query) > 0 THEN 2
             WHEN criteria.title_only THEN 3
             WHEN criteria.title_or_tag THEN 4
             ELSE 5 END AS rank
      FROM documents CROSS JOIN input
      CROSS JOIN LATERAL (
        SELECT bool_and(NOT tagged AND strpos(title, word) > 0) AS title_only,
               bool_and(word = ANY(tags) OR (NOT tagged AND strpos(title, word) > 0)) AS title_or_tag,
               bool_and(word = ANY(tags) OR (NOT tagged AND (strpos(title, word) > 0
                 ${board ? Prisma.sql`OR strpos(body, word) > 0` : Prisma.empty}))) AS eligible
        FROM terms
      ) AS criteria
      WHERE criteria.eligible ${fallback === true ? Prisma.sql`AND false` : Prisma.empty}
    ), ranked AS (
      SELECT * FROM matches
      UNION ALL
      SELECT id, "createdAt", 6 AS rank
      FROM documents CROSS JOIN input
      WHERE ${
        fallback === false
          ? Prisma.sql`false`
          : Prisma.sql`
        ${fallback === null ? Prisma.sql`NOT EXISTS (SELECT 1 FROM matches) AND` : Prisma.empty}
        NOT EXISTS (SELECT 1 FROM terms WHERE tagged)
        AND char_length(replace(input.query, ' ', '')) >= 2
        AND (
          strpos(replace(title, ' ', ''), replace(input.query, ' ', '')) > 0
          OR EXISTS (
            SELECT 1 FROM unnest(documents.tags) AS item(tag)
            WHERE replace(tag, ' ', '') = replace(input.query, ' ', '')
          )
        )`
      }
    )
  `;
}

export async function searchProducts(
  search: string,
  cursor: ProductCursor | null
) {
  const source = Prisma.sql`
    SELECT p.id, p."createdAt", p.title, ''::text AS body, t.hashtag AS tags
    FROM "Product" p LEFT JOIN "HashTag" t ON t."productId" = p.id
    WHERE p.status = 'READY' AND p."saleStatus" = 'ACTIVE'
      AND p."moderationHiddenAt" IS NULL
  `;
  const rows = await client.$transaction(
    async (tx) => {
      const ranked = await tx.$queryRaw<RankedRow[]>`
      ${rankedSearch(search, source, false, cursor?.fallback ?? null)}
      SELECT id, "createdAt", rank FROM ranked
      ${
        cursor
          ? Prisma.sql`WHERE rank > ${cursor.rank} OR (
          rank = ${cursor.rank} AND ("createdAt", id) < (${cursor.createdAt}, ${cursor.id})
        )`
          : Prisma.empty
      }
      ORDER BY rank, "createdAt" DESC, id DESC
      LIMIT ${productPageSize + 1}
    `;
      const page = ranked.slice(0, productPageSize);
      const products = await tx.product.findMany({
        where: { id: { in: page.map(({ id }) => id) } },
        select: {
          id: true,
          title: true,
          auth: true,
          image: true,
          ratio: true,
          dominantColor: true
        }
      });
      const byId = new Map(products.map((product) => [product.id, product]));
      const last = page[page.length - 1];
      return {
        products: page.map(({ id }) => byId.get(id)!),
        nextCursor:
          last && ranked.length > productPageSize
            ? Buffer.from(
                JSON.stringify([
                  search,
                  last.rank,
                  last.createdAt.toISOString(),
                  last.id,
                  last.rank === 6
                ])
              ).toString('base64url')
            : null
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }
  );
  return rows;
}

export async function searchBoards({ search, category, page }: BoardFilters) {
  const source = Prisma.sql`
    SELECT b.id, b."createdAt", b.title, b.description AS body, t.hashtag AS tags
    FROM "Board" b LEFT JOIN "BoardTag" t ON t."boardId" = b.id
    WHERE b."deletionStatus" = 'ACTIVE' AND b."moderationHiddenAt" IS NULL
    ${category ? Prisma.sql`AND b.category = ${boardCategories[category].value}` : Prisma.empty}
  `;
  return client.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<BoardSearchRow[]>`
      ${rankedSearch(search, source, true, null)}
      SELECT selected.id, totals.total FROM (SELECT count(*)::int AS total FROM ranked) totals
      LEFT JOIN (
        SELECT id, rank, "createdAt" FROM ranked
        ORDER BY rank, "createdAt" DESC, id DESC
        LIMIT ${boardPageSize} OFFSET ${(page - 1) * boardPageSize}
      ) selected ON true
      ORDER BY selected.rank, selected."createdAt" DESC, selected.id DESC
    `;
      const ids = rows.flatMap(({ id }) => (id === null ? [] : [id]));
      const boards = await tx.board.findMany({
        where: { id: { in: ids } },
        include: boardCardInclude
      });
      const byId = new Map(boards.map((board) => [board.id, board]));
      const totalItems = rows[0]?.total ?? 0;
      const totalPages = Math.max(1, Math.ceil(totalItems / boardPageSize));
      return {
        boards: ids.map((id) => byId.get(id)!),
        meta: {
          page,
          limit: boardPageSize,
          totalItems,
          totalPages,
          hasNext: page < totalPages,
          hasPrev: page > 1
        }
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }
  );
}
