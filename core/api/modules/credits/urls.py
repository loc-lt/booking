from django.urls import path

from modules.credits import views

urlpatterns = [
    path("credits/balance", views.CreditBalanceView.as_view()),
    path("credits/entries", views.CreditEntryListView.as_view()),
    path("credits/grants", views.CreditGrantView.as_view()),
]
