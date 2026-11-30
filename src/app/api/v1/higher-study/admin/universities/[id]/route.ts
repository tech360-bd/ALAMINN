import {
  makeGetHandler,
  makeUpdateHandler,
  makeDeleteHandler,
} from "@/lib/higher-study/admin-factory";
import { universityConfig } from "../../_configs";

export const dynamic = "force-dynamic";

export const GET = makeGetHandler(universityConfig);
export const PUT = makeUpdateHandler(universityConfig);
export const DELETE = makeDeleteHandler(universityConfig);
