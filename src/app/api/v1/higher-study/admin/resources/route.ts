import {
  makeListHandler,
  makeCreateHandler,
} from "@/lib/higher-study/admin-factory";
import { resourceConfig } from "../_configs";

export const dynamic = "force-dynamic";

export const GET = makeListHandler(resourceConfig);
export const POST = makeCreateHandler(resourceConfig);
