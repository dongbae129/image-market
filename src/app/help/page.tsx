import FindAccount from './FindAccount';

export default async function HelpPage({
  searchParams
}: {
  searchParams: Promise<{ mode?: string | string[] }>;
}) {
  const { mode } = await searchParams;
  return <FindAccount mode={mode === 'password' ? 'password' : 'id'} />;
}
