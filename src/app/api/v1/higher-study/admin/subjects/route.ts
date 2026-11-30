import {
  makeListHandler,
  makeCreateHandler,
} from "@/lib/higher-study/admin-factory";
import { subjectConfig } from "../_configs";

export const dynamic = "force-dynamic";

export const GET = makeListHandler(subjectConfig);
export const POST = makeCreateHandler(subjectConfig);
