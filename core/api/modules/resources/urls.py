from django.urls import path

from modules.resources import forms_views, views

urlpatterns = [
    path("booking-forms", forms_views.BookingFormListView.as_view()),
    path("booking-forms/<uuid:form_id>", forms_views.BookingFormDetailView.as_view()),
    path("booking-forms/<uuid:form_id>/publish", forms_views.BookingFormPublishView.as_view()),
    path(
        "resources/<uuid:resource_id>/booking-form", forms_views.ResourceBookingFormView.as_view()
    ),
    path(
        "resource-types/<uuid:resource_type_id>/sites/<uuid:site_id>/services",
        views.ResourceTypeServicesView.as_view(),
    ),
    path("extras", views.ExtraListView.as_view()),
    path("extras/<uuid:extra_id>", views.ExtraDetailView.as_view()),
    path("sites", views.SiteListView.as_view()),
    path("sites/<uuid:site_id>", views.SiteDetailView.as_view()),
    path("sites/<uuid:site_id>/close", views.SiteCloseView.as_view()),
    path("sites/<uuid:site_id>/reopen", views.SiteReopenView.as_view()),
    path("resource-types", views.ResourceTypeListView.as_view()),
    path("resource-types/<uuid:resource_type_id>", views.ResourceTypeDetailView.as_view()),
    path("resource-types/<uuid:resource_type_id>/fields", views.ResourceTypeFieldsView.as_view()),
    path(
        "resource-types/<uuid:resource_type_id>/fields/<slug:key>/archive",
        views.ResourceTypeFieldArchiveView.as_view(),
    ),
    path(
        "resource-types/<uuid:resource_type_id>/versions",
        views.ResourceTypeVersionsView.as_view(),
    ),
    path(
        "resource-types/<uuid:resource_type_id>/versions/<int:version>/restore",
        views.ResourceTypeRestoreView.as_view(),
    ),
    path("resources", views.ResourceListView.as_view()),
    path("resources/bulk-action", views.BulkResourceActionView.as_view()),
    path("resources/<uuid:resource_id>", views.ResourceDetailView.as_view()),
    path("resources/<uuid:resource_id>/maintenance", views.ResourceMaintenanceView.as_view()),
    path("resources/<uuid:resource_id>/activate", views.ResourceActivateView.as_view()),
    path("resources/<uuid:resource_id>/deactivate", views.ResourceDeactivateView.as_view()),
]
