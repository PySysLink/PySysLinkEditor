import asyncio

from enum import Enum
import inspect
import json
import os
import sys
import yaml
import matplotlib.pyplot as plt
import mpld3
from mpld3 import plugins



from RPCServer import RPCServer


# Attempt to import pysyslink_toolkit once; record availability
toolkit_error_msg = (
        "\n[ERROR] Missing required dependency 'pysyslink_toolkit'.\n"
        "Please install it in your selected Python environment:\n"
        "    pip install pysyslink_toolkit\n"
    )

toolkit_module_name = "pysyslink_toolkit"
_toolkit = None 


def get_simulation_configuration(pslkPath: str):
    """
    Load the simulation configuration from the given PSLK path.
    """
    with open(pslkPath, encoding="utf-8") as f:
        system_json = json.load(f)

    sim_config_path = system_json.get("simulation_configuration", [])
    # Resolve to absolute path if not already absolute
    if not os.path.isabs(sim_config_path):
        pslk_dir = os.path.dirname(os.path.abspath(pslkPath))
        sim_config_path = os.path.normpath(
            os.path.join(pslk_dir, sim_config_path)
        )

    with open(sim_config_path, encoding="utf-8") as f:
        sim_config = yaml.safe_load(f)
    
    return sim_config, sim_config_path

def get_toolkit_config_path(pslkPath: str, context: dict | None = None) -> str | None:
    """
    Get the toolkit configuration path from the PSLK file. A submodel uses the one of the model of its context.
    """
    if context is not None:
        pslkPath = context.get("pslkPath") or pslkPath
    if pslkPath.lower().endswith(".spslk"):
        return None

    with open(pslkPath, encoding="utf-8") as f:
        try:
            text = f.read()
            system_json = json.loads(text) if text.strip() else {}  # The files are empty when they are created
        except json.JSONDecodeError as e:
            server.warn(f"Invalid PSLK file format: {e}")
            return None
        
    # Older versions of the toolkit do not have reserved names for the files
    if hasattr(get_toolkit(), "get_configuration_file"):
        return get_toolkit().get_configuration_file(system_json, "toolkit_configuration_path", pslkPath)

    toolkit_config_path = system_json.get("toolkit_configuration_path", None)

    if toolkit_config_path is None or toolkit_config_path == "":
        return None

    # Resolve to absolute path if not already absolute
    if not os.path.isabs(toolkit_config_path):
        pslk_dir = os.path.dirname(os.path.abspath(pslkPath))
        toolkit_config_path = os.path.normpath(
            os.path.join(pslk_dir, toolkit_config_path)
        )

    return toolkit_config_path

def try_import_toolkit():
    global _toolkit
    try:
        import pysyslink_toolkit
        _toolkit = pysyslink_toolkit
    except ImportError as e:
        raise RuntimeError(toolkit_error_msg + f"\nError: {e}")
    
def is_toolkit_imported():
    return _toolkit is not None

def before_request():
    if not is_toolkit_imported():
        try_import_toolkit()

def get_toolkit():
    if not is_toolkit_imported():
        raise RuntimeError("Tried to access the toolkit before importing it")
    return _toolkit


def get_context_arguments(context: dict | None) -> dict:
    """Older versions of the toolkit do not have submodels, so the argument is only given when there is a context"""
    if context is None:
        return {}
    return { "context": get_toolkit().SubmodelContext(
        pslk_path=context.get("pslkPath"),
        block_ids=context.get("blockIds", []),
        mask=context.get("mask"),
        initialization_script=context.get("initializationScript"),
    ) }

async def set_log_settings(level: str, topics: list):
    try:
        from pysyslink_toolkit.logs import LogOptions, configure_logging
    except ImportError:
        return  # Older versions of the toolkit do not have it
    configure_logging(LogOptions(level, tuple(topics)))

async def run_simulation(pslkPath: str):
    toolkit = get_toolkit()

    sim_config, sim_config_path = get_simulation_configuration(pslkPath)
    pslk_base, pslk_ext = os.path.splitext(pslkPath)
    if pslk_ext.lower() == ".pslk":
        default_low_level = pslk_base + "_low_level_system.yaml"
    else:
        default_low_level = pslkPath + "_low_level_system.yaml"

    low_level_system_yaml_path = sim_config.get("low_level_system_yaml_path", default_low_level)

    # Compile high-level to low-level YAML
    result = toolkit.compile_system(
        get_toolkit_config_path(pslkPath),
        pslkPath,
        low_level_system_yaml_path
    )

    if result != 'success':
        raise RuntimeError(f"Compilation failed with message: {result}")

    stop_time = sim_config.get("stop_time", 10)
    start_time = sim_config.get("start_time", 0)
    total_time = stop_time - start_time

    # Milestone tracking
    milestones = set(range(5, 101, 5))  # 5, 10, ..., 100
    last_percent = 0

    def display_callback(event):
        nonlocal last_percent
        # Print as before
        server.send_notification(
            event="displayValueUpdate",
            data={
                "displayId": event.value_id,
                "value": event.value,
                "simulationTime": event.simulation_time
            }
        )

        # Calculate progress percentage
        if total_time > 0:
            percent = int(100 * (event.simulation_time - start_time) / total_time)
            # Only send if we've crossed a new 5% milestone
            if percent >= last_percent + 5 and percent in milestones:
                last_percent = percent
                # Send notification to frontend
                server.send_notification(
                    event="progress",
                    data={"progress": percent}
                )


    result = await toolkit.run_simulation(
        get_toolkit_config_path(pslkPath),
        low_level_system_yaml_path,
        sim_config_path,  
        display_callback=display_callback
    )
    return result

class EnumEncoder(json.JSONEncoder):
    def default(self, obj):
        if isinstance(obj, Enum):
            return obj.value
        return super().default(obj)

async def get_libraries(pslkPath: str, context: dict | None = None):
    toolkit = get_toolkit()
    toolkit_config_path = get_toolkit_config_path(pslkPath, context)
    libraries = toolkit.get_available_block_libraries_with_previews(toolkit_config_path)

    palette = None
    palette_error = None
    # Older versions of the toolkit do not have this function
    if hasattr(toolkit, "get_block_palette"):
        try:
            palette = toolkit.get_block_palette(toolkit_config_path, libraries)
        except Exception as e:
            # The blocks can still be used without being organized
            palette_error = str(e)

    return json.dumps(
        { "libraries": libraries, "palette": palette, "paletteError": palette_error }, cls=EnumEncoder
    )

async def get_block_render_information(block: str, pslkPath: str, context: dict | None = None):
    render_information = get_toolkit().get_block_render_information(
        get_toolkit_config_path(pslkPath, context), block, pslkPath, **get_context_arguments(context)
    )
    return render_information.to_json()

async def get_subsystem_render_information(subsystem: str, pslkPath: str, context: dict | None = None):
    render_information = get_toolkit().get_subsystem_render_information(
        get_toolkit_config_path(pslkPath, context), subsystem, pslkPath, **get_context_arguments(context)
    )
    return render_information.to_json()

def get_results_path(pslkPath: str, context: dict | None) -> str | None:
    if not hasattr(get_toolkit(), "get_results_path"):
        return None # Older versions of the toolkit
    try:
        return get_toolkit().get_results_path(pslkPath, **get_context_arguments(context))
    except Exception as e:
        # The html of a block that needs the results has the error too
        server.warn(f"The file with the results was not found: {e}")
        return None

async def get_block_html(block: str, pslkPath: str, subsystemIds: list = [], context: dict | None = None, theme: str = "light"):
    toolkit = get_toolkit()
    # Older versions of the toolkit do not have this error, or some of the arguments
    user_error = getattr(toolkit, "BlockHtmlError", ())
    supported = inspect.signature(toolkit.get_block_html).parameters
    arguments = { name: value for name, value in (("parent_ids", subsystemIds), ("theme", theme)) if name in supported }
    arguments.update(get_context_arguments(context))
    results_path = get_results_path(pslkPath, context)
    try:
        # In a thread, as it may run a script of the user, and other requests can not wait for it
        html_str = await asyncio.to_thread(
            toolkit.get_block_html, get_toolkit_config_path(pslkPath, context), block, pslkPath, **arguments
        )
    except user_error as e:
        return { "error": str(e), "resultsPath": results_path }
    return { "html": html_str, "resultsPath": results_path }

async def get_mask_html(pslkPath: str, context: dict):
    toolkit = get_toolkit()
    try:
        return { "html": await asyncio.to_thread(toolkit.get_mask_html, pslkPath, **get_context_arguments(context)) }
    except toolkit.BlockHtmlError as e:
        return { "error": str(e) }

async def get_submodel_path(block: dict, pslkPath: str, context: dict | None = None):
    return { "path": get_toolkit().get_submodel_path(block, pslkPath, **get_context_arguments(context)) }


server = RPCServer(before_request)
server.register_method("setLogSettings", set_log_settings)
server.register_method("runSimulation", run_simulation)
server.register_method("getLibraries", get_libraries)
server.register_method("getBlockRenderInformation", get_block_render_information)
server.register_method("getSubsystemRenderInformation", get_subsystem_render_information)
server.register_method("getBlockHTML", get_block_html)
server.register_method("getMaskHTML", get_mask_html)
server.register_method("getSubmodelPath", get_submodel_path)

if __name__ == "__main__":
    asyncio.run(server.start())
