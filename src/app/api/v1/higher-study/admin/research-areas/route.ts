import {
  makeListHandler,
  makeCreateHandler,
} from "@/lib/higher-study/admin-factory";
import { researchAreaConfig } from "../_configs";

export const dynamic = "force-dynamic";

export const GET = makeListHandler(researchAreaConfig);
export const POST = makeCreateHandler(researchAreaConfig);
