import {
  makeGetHandler,
  makeUpdateHandler,
  makeDeleteHandler,
} from "@/lib/higher-study/admin-factory";
import { researchAreaConfig } from "../../_configs";

export const dynamic = "force-dynamic";

export const GET = makeGetHandler(researchAreaConfig);
export const PUT = makeUpdateHandler(researchAreaConfig);
export const DELETE = makeDeleteHandler(researchAreaConfig);
