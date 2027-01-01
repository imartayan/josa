use std::cell::RefCell;
use std::sync::OnceLock;

use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, ClassBuilder, Sel};
use objc2::{class, msg_send, sel};
use objc2_foundation::NSString;
use tauri::{AppHandle, Wry};

type SelectionHandler = Box<dyn Fn(String) + Send + Sync>;

static HANDLER: OnceLock<SelectionHandler> = OnceLock::new();

thread_local! {
    static PROVIDER: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
}

unsafe extern "C" {
    fn NSUpdateDynamicServices();
}

pub fn register(app: &AppHandle<Wry>, handler: impl Fn(String) + Send + Sync + 'static) {
    let _ = HANDLER.set(Box::new(handler));
    let _ = app.run_on_main_thread(register_on_main);
}

fn register_on_main() {
    let cls = provider_class();
    PROVIDER.with(|cell| {
        let mut slot = cell.borrow_mut();
        let provider = slot.get_or_insert_with(|| unsafe {
            let obj: Option<Retained<AnyObject>> = msg_send![cls, new];
            obj.expect("JosaServicesProvider new failed")
        });
        unsafe {
            let ns_app: Option<Retained<AnyObject>> =
                msg_send![class!(NSApplication), sharedApplication];
            if let Some(ns_app) = ns_app {
                let _: () = msg_send![&*ns_app, setServicesProvider: &**provider];
            }
            NSUpdateDynamicServices();
        }
    });
}

fn provider_class() -> &'static AnyClass {
    if let Some(existing) = AnyClass::get(c"JosaServicesProvider") {
        return existing;
    }
    let mut builder = ClassBuilder::new(c"JosaServicesProvider", class!(NSObject))
        .expect("JosaServicesProvider class already exists");
    unsafe {
        builder.add_method(
            sel!(breakDownSelection:userData:error:),
            break_down_selection as extern "C-unwind" fn(_, _, _, _, _),
        );
    }
    builder.register()
}

extern "C-unwind" fn break_down_selection(
    _this: &AnyObject,
    _cmd: Sel,
    pboard: *const AnyObject,
    _user_data: *const AnyObject,
    _error: *mut *const AnyObject,
) {
    let Some(pboard) = (unsafe { pboard.as_ref() }) else {
        return;
    };
    let text = read_pasteboard_string(pboard);
    if let Some(text) = text
        && let Some(handler) = HANDLER.get()
    {
        handler(text);
    }
}

fn read_pasteboard_string(pboard: &AnyObject) -> Option<String> {
    for ptype in ["public.utf8-plain-text", "NSStringPboardType"] {
        let ns_type = NSString::from_str(ptype);
        let value: Option<Retained<NSString>> =
            unsafe { msg_send![pboard, stringForType: &*ns_type] };
        if let Some(s) = value {
            let trimmed = s.to_string().trim().to_owned();
            if !trimmed.is_empty() {
                return Some(trimmed);
            }
        }
    }
    None
}
