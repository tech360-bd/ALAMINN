import {
  makeListHandler,
  makeCreateHandler,
} from "@/lib/higher-study/admin-factory";
import { scholarshipConfig } from "../_configs";

export const dynamic = "force-dynamic";

export const GET = makeListHandler(scholarshipConfig);
export const POST = makeCreateHandler(scholarshipConfig);
