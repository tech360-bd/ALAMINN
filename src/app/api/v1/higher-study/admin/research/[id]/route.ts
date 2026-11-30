import {
  makeGetHandler,
  makeUpdateHandler,
  makeDeleteHandler,
} from "@/lib/higher-study/admin-factory";
import { researchConfig } from "../../_configs";

export const dynamic = "force-dynamic";

export const GET = makeGetHandler(researchConfig);
export const PUT = makeUpdateHandler(researchConfig);
export const DELETE = makeDeleteHandler(researchConfig);
