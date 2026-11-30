import {
  makeListHandler,
  makeCreateHandler,
} from "@/lib/higher-study/admin-factory";
import { supervisorConfig } from "../_configs";

export const dynamic = "force-dynamic";

export const GET = makeListHandler(supervisorConfig);
export const POST = makeCreateHandler(supervisorConfig);
