import { Suspense } from "react";
import { PassportCard } from "@/components/PassportCard";
import { verify } from "@/lib/passport";

async function PassportView({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const result = verify(decodeURIComponent(token));
  if (!result)
    return <p className="mt-10 text-lg">This passport link is damaged. Ask whoever shared it for a fresh copy.</p>;
  const { passport, valid } = result;
  const rescan = `/?${new URLSearchParams({ ...(passport.repo ? { repo: passport.repo } : {}), ...(passport.url ? { url: passport.url } : {}) })}`;
  return (
    <>
      <PassportCard p={passport} valid={valid} />
      <p className="mt-5 max-w-[72ch] text-sm text-muted">
        This record was produced by an automated scan of the repository and live site on the date shown. Post Deployed signs it, so any change to the record breaks the
        signature. It shows the state at that moment, not today.{" "}
        <a className="font-semibold text-ink underline decoration-tag decoration-2 underline-offset-4" href={rescan}>
          Run a fresh scan
        </a>
      </p>
    </>
  );
}

export default function Page({ params }: PageProps<"/p/[token]">) {
  return (
    <main className="mx-auto max-w-[1000px] px-5 py-10 sm:px-8">
      <a href="/" className="wide inline-flex items-center gap-2 text-lg font-extrabold">
        <span className="tag-shape inline-block h-5 w-3.5 bg-tag" aria-hidden />
        Post Deployed
      </a>
      <div className="mt-10">
        <Suspense fallback={<p className="text-muted">Checking the signature</p>}>
          <PassportView params={params} />
        </Suspense>
      </div>
    </main>
  );
}
