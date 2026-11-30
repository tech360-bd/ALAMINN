import {
  makeListHandler,
  makeCreateHandler,
} from "@/lib/higher-study/admin-factory";
import { courseConfig } from "../_configs";

export const dynamic = "force-dynamic";

export const GET = makeListHandler(courseConfig);
export const POST = makeCreateHandler(courseConfig);
