import {
  makeGetHandler,
  makeUpdateHandler,
  makeDeleteHandler,
} from "@/lib/higher-study/admin-factory";
import { subjectConfig } from "../../_configs";

export const dynamic = "force-dynamic";

export const GET = makeGetHandler(subjectConfig);
export const PUT = makeUpdateHandler(subjectConfig);
export const DELETE = makeDeleteHandler(subjectConfig);
