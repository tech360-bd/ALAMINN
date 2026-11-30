import {
  makeGetHandler,
  makeUpdateHandler,
  makeDeleteHandler,
} from "@/lib/higher-study/admin-factory";
import { scholarshipConfig } from "../../_configs";

export const dynamic = "force-dynamic";

export const GET = makeGetHandler(scholarshipConfig);
export const PUT = makeUpdateHandler(scholarshipConfig);
export const DELETE = makeDeleteHandler(scholarshipConfig);
