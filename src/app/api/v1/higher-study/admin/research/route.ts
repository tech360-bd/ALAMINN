import {
  makeListHandler,
  makeCreateHandler,
} from "@/lib/higher-study/admin-factory";
import { researchConfig } from "../_configs";

export const dynamic = "force-dynamic";

export const GET = makeListHandler(researchConfig);
export const POST = makeCreateHandler(researchConfig);
