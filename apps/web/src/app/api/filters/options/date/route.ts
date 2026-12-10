import { NextRequest } from "next/server";
import { handleWithDataSource } from "../../../_lib/backend";
import { type ScopeContext, scopeStudyIdsCsv } from "../../../_lib/access-scope";
import { withBrandPrivacy } from "../../../_lib/brand-privacy";

export const dynamic = "force-dynamic";

async function handleGET(request: NextRequest, scopeContext: ScopeContext) {
  const queryObj = Object.fromEntries(request.nextUrl.searchParams.entries());
  if (scopeContext.allowedStudyIds !== null) {
    const scopedCsv = scopeStudyIdsCsv(queryObj.study_ids || queryObj.studies, scopeContext.allowedStudyIds);
    queryObj.study_ids = scopedCsv || "";
    queryObj.studies = scopedCsv || "";
  }
  const queryString = new URLSearchParams(queryObj).toString();
  const query = queryString ? `?${queryString}` : "";
  return handleWithDataSource(
    request,
    `/filters/options/date${query}`,
    "bbs_filters_options_date",
    {
      query: queryObj,
      payload: {},
    },
    { method: "GET" }
  );
}

// Alias de estudio y privacidad de marcas (B-022/B-023).
export function GET(request: NextRequest) {
  return withBrandPrivacy(request, handleGET);
}
