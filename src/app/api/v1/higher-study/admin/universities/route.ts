import {
  makeListHandler,
  makeCreateHandler,
} from "@/lib/higher-study/admin-factory";
import { universityConfig } from "../_configs";

export const dynamic = "force-dynamic";

export const GET = makeListHandler(universityConfig);
export const POST = makeCreateHandler(universityConfig);
