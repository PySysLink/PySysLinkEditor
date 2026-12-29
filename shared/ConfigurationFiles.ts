// The optional files of a model. The toolkit describes them in its README.
import { JsonData } from "./JsonTypes";

/** By the name of their property in the model */
export type ConfigurationFile = keyof Pick<
    JsonData, "simulation_configuration" | "initialization_python_script_path" | "toolkit_configuration_path"
>;

/** The files with these names, in the folder of the model, are used if it does not select other ones. The toolkit has them too. */
export const RESERVED_NAMES: Record<ConfigurationFile, string> = {
    simulation_configuration: "simulation_options.yaml",
    initialization_python_script_path: "init_script.py",
    toolkit_configuration_path: "toolkit_config.yaml",
};
