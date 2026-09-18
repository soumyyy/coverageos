import jsonschema
from app.contracts import builders
from app.contracts.export import TOP_LEVEL_MODELS, build_schema

def test_every_example_model_is_exported():
    names = {m.__name__ for m in TOP_LEVEL_MODELS}
    assert set(builders.EXAMPLES) <= names

def test_examples_validate_against_exported_schema():
    schema = build_schema()
    for name, make in builders.EXAMPLES.items():
        data = make().model_dump(mode="json")
        jsonschema.validate(data, {"$ref": f"#/definitions/{name}", "definitions": schema["definitions"]})
