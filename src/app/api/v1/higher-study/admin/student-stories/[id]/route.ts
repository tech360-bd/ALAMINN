import {
  makeGetHandler,
  makeUpdateHandler,
  makeDeleteHandler,
} from "@/lib/higher-study/admin-factory";
import { studentStoryConfig } from "../../_configs";

export const dynamic = "force-dynamic";

export const GET = makeGetHandler(studentStoryConfig);
export const PUT = makeUpdateHandler(studentStoryConfig);
export const DELETE = makeDeleteHandler(studentStoryConfig);
