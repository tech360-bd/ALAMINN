import {
  makeListHandler,
  makeCreateHandler,
} from "@/lib/higher-study/admin-factory";
import { studentStoryConfig } from "../_configs";

export const dynamic = "force-dynamic";

export const GET = makeListHandler(studentStoryConfig);
export const POST = makeCreateHandler(studentStoryConfig);
