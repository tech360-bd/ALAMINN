import {
  makeGetHandler,
  makeUpdateHandler,
  makeDeleteHandler,
} from "@/lib/higher-study/admin-factory";
import { courseConfig } from "../../_configs";

export const dynamic = "force-dynamic";

export const GET = makeGetHandler(courseConfig);
export const PUT = makeUpdateHandler(courseConfig);
export const DELETE = makeDeleteHandler(courseConfig);
